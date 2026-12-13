const engine = require('./engine/index.js');

function stripId(obj) {
  const copy = { ...obj };
  delete copy._id;
  return copy;
}

function handDocId(roomId, openid) {
  return `${roomId}_${openid}`;
}

async function loadAllHands(tx, room, secrets) {
  const hands = {};
  for (const seat of room.seats) {
    if (seat.type === 'AI') {
      hands[seat.seatIndex] = (secrets.aiHands && secrets.aiHands[seat.seatIndex]) || [];
    } else {
      const snap = await tx.collection('player_hands').doc(handDocId(room.roomId, seat.openid)).get();
      hands[seat.seatIndex] = (snap.data && snap.data.cards) || [];
    }
  }
  return hands;
}

async function persistResult(tx, result) {
  const { room, secrets, hands } = result;
  await tx.collection('rooms').doc(room.roomId).set({ data: stripId(room) });
  await tx.collection('room_secrets').doc(room.roomId).set({ data: stripId(secrets) });

  for (const seat of room.seats) {
    if (seat.type === 'HUMAN') {
      await tx
        .collection('player_hands')
        .doc(handDocId(room.roomId, seat.openid))
        .set({
          data: {
            _openid: seat.openid,
            roomId: room.roomId,
            openid: seat.openid,
            seatIndex: seat.seatIndex,
            cards: hands[seat.seatIndex] || [],
            version: room.version,
            updatedAt: room.updatedAt,
          },
        });
    }
  }
}

async function handleGameAction(event, ctx) {
  const { openid, db, now = () => Date.now(), rng = Math.random } = ctx;
  if (!openid) {
    return { ok: false, error: '未获取到微信用户身份' };
  }

  const { action, roomId } = event;
  if (!roomId) {
    return { ok: false, error: '缺少 roomId' };
  }

  try {
    return await db.runTransaction(async (tx) => {
      const roomSnap = await tx.collection('rooms').doc(roomId).get();
      const room = roomSnap.data;
      const ts = now();

      if (action === 'START_GAME') {
        if (room.hostOpenId !== openid) {
          return { ok: false, error: '仅房主可开始牌局' };
        }
        if (room.status !== 'WAITING' && room.status !== 'ROUND_OVER') {
          return { ok: false, error: '当前状态不可开局' };
        }
        if (room.seats.length < 2) {
          return { ok: false, error: '至少需要 2 名玩家才能开局' };
        }
        const unready = room.seats.find(
          (s) => s.type === 'HUMAN' && s.openid !== room.hostOpenId && !s.ready
        );
        if (unready && room.status === 'WAITING') {
          return { ok: false, error: `玩家 ${unready.nickName} 尚未准备` };
        }

        const result = engine.startRound(room, rng, ts);
        await persistResult(tx, result);
        return { ok: true, event: result.event, turnSeq: result.room.turnSeq };
      }

      if (action === 'SEND_EMOTE') {
        const seat = room.seats.find((s) => s.type === 'HUMAN' && s.openid === openid);
        if (!seat) return { ok: false, error: '你不在该房间中' };
        const prevSeq = room.lastEmote ? room.lastEmote.seq : 0;
        room.lastEmote = {
          seatIndex: seat.seatIndex,
          emoteId: String(event.emoteId || 'tea'),
          text: String(event.text || '').slice(0, 24),
          seq: prevSeq + 1,
          timestamp: ts,
        };
        room.version += 1;
        room.updatedAt = ts;
        await tx.collection('rooms').doc(roomId).set({ data: stripId(room) });
        return { ok: true };
      }

      if (action === 'TOGGLE_AUTO_PLAY') {
        const seat = room.seats.find((s) => s.type === 'HUMAN' && s.openid === openid);
        if (!seat) return { ok: false, error: '你不在该房间中' };
        seat.autoPlay = Boolean(event.enabled);
        // 本人回合内取消托管时刷新倒计时，避免立刻被超时再次踢回托管
        if (
          !seat.autoPlay &&
          room.status === 'PLAYING' &&
          room.currentTurnSeat === seat.seatIndex
        ) {
          room.turnDeadline = ts + room.config.turnTimeoutSec * 1000;
        }
        room.version += 1;
        room.updatedAt = ts;
        await tx.collection('rooms').doc(roomId).set({ data: stripId(room) });
        return { ok: true, autoPlay: seat.autoPlay };
      }

      if (room.status !== 'PLAYING') {
        return { ok: true, noop: true };
      }

      if (
        event.expectedTurnSeq !== undefined &&
        Number(event.expectedTurnSeq) !== room.turnSeq
      ) {
        return { ok: true, noop: true, turnSeq: room.turnSeq };
      }

      const secretsSnap = await tx.collection('room_secrets').doc(roomId).get();
      const secrets = secretsSnap.data;

      if (action === 'PLAY_CARDS') {
        const seat = room.seats.find((s) => s.type === 'HUMAN' && s.openid === openid);
        if (!seat || seat.seatIndex !== room.currentTurnSeat) {
          return { ok: false, error: '尚未轮到你出牌' };
        }
        const hands = await loadAllHands(tx, room, secrets);
        const result = engine.applyPlay(
          room,
          secrets,
          hands,
          seat.seatIndex,
          event.cardIds,
          event.preferredOption,
          ts
        );
        await persistResult(tx, result);
        return { ok: true, event: result.event, turnSeq: result.room.turnSeq };
      }

      if (action === 'PASS') {
        const seat = room.seats.find((s) => s.type === 'HUMAN' && s.openid === openid);
        if (!seat || seat.seatIndex !== room.currentTurnSeat) {
          return { ok: false, error: '尚未轮到你过牌' };
        }
        const hands = await loadAllHands(tx, room, secrets);
        const result = engine.applyPass(room, secrets, hands, seat.seatIndex, ts);
        await persistResult(tx, result);
        return { ok: true, event: result.event, turnSeq: result.room.turnSeq };
      }

      if (action === 'STEP_AI') {
        const callerInRoom = room.seats.some((s) => s.type === 'HUMAN' && s.openid === openid);
        if (!callerInRoom) {
          return { ok: false, error: '无权推进该房间' };
        }
        const curSeat = room.seats[room.currentTurnSeat];
        if (!curSeat || (curSeat.type !== 'AI' && !curSeat.autoPlay)) {
          return { ok: true, noop: true };
        }
        const hands = await loadAllHands(tx, room, secrets);
        const mode = curSeat.type === 'AI' ? 'AI' : 'TIMEOUT';
        const result = engine.applyAiOrTimeoutStep(room, secrets, hands, mode, ts);
        await persistResult(tx, result);
        return { ok: true, event: result.event, turnSeq: result.room.turnSeq };
      }

      if (action === 'TIMEOUT_TICK') {
        const callerInRoom = room.seats.some((s) => s.type === 'HUMAN' && s.openid === openid);
        if (!callerInRoom) {
          return { ok: false, error: '无权触发该房间超时' };
        }
        if (ts < room.turnDeadline) {
          return { ok: true, noop: true };
        }
        const hands = await loadAllHands(tx, room, secrets);
        const result = engine.applyAiOrTimeoutStep(room, secrets, hands, 'TIMEOUT', ts);
        await persistResult(tx, result);
        return { ok: true, event: result.event, turnSeq: result.room.turnSeq };
      }

      return { ok: false, error: `未知牌局操作：${action}` };
    });
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : '牌局处理失败' };
  }
}

module.exports = { handleGameAction };
