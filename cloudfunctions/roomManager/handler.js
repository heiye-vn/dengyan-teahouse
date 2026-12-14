const crypto = require('crypto');

const AI_NAMES = [
  '茶博士',
  '竹林客',
  '青瓷翁',
  '闲云君',
  '紫砂居士',
  '清风客',
  '松烟道人',
  '听雨阁主',
];

const DEFAULT_CONFIG = {
  maxPlayers: 4,
  deckCount: 1,
  drawMode: 'WINNER_ONLY',
  maxScoreCap: 40,
  oneCardSafe: true,
  baseScore: 1,
  turnTimeoutSec: 25,
};

function stripId(obj) {
  const copy = { ...obj };
  delete copy._id;
  return copy;
}

function genRoomId() {
  return `room_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

function genRoomCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function normalizeConfig(input) {
  const raw = input || {};
  const maxPlayers = Math.min(8, Math.max(2, Number(raw.maxPlayers) || DEFAULT_CONFIG.maxPlayers));
  const defaultDeck = maxPlayers >= 7 ? 2 : 1;
  const deckCount = raw.deckCount === 1 || raw.deckCount === 2 ? raw.deckCount : defaultDeck;
  const drawMode = raw.drawMode === 'ALL_PLAYERS' ? 'ALL_PLAYERS' : 'WINNER_ONLY';
  const rawCap = raw.maxScoreCap;
  const maxScoreCap =
    rawCap !== undefined && [0, 20, 40, 80].includes(Number(rawCap))
      ? Number(rawCap)
      : DEFAULT_CONFIG.maxScoreCap;
  const oneCardSafe = raw.oneCardSafe === undefined ? DEFAULT_CONFIG.oneCardSafe : Boolean(raw.oneCardSafe);
  const baseScore = Math.max(1, Math.min(10, Number(raw.baseScore) || DEFAULT_CONFIG.baseScore));
  const turnTimeoutSec = Math.max(10, Math.min(60, Number(raw.turnTimeoutSec) || DEFAULT_CONFIG.turnTimeoutSec));
  return { maxPlayers, deckCount, drawMode, maxScoreCap, oneCardSafe, baseScore, turnTimeoutSec };
}

function pickAiProfile(existingSeats) {
  const usedNames = new Set(existingSeats.map((s) => s.nickName));
  const usedAvatars = new Set(existingSeats.map((s) => s.avatarId));
  const nickName = AI_NAMES.find((n) => !usedNames.has(n)) || `茶客${existingSeats.length + 1}`;
  let avatarId = 'tea_01';
  for (let i = 1; i <= 8; i++) {
    const id = `tea_0${i}`;
    if (!usedAvatars.has(id)) {
      avatarId = id;
      break;
    }
  }
  return { nickName, avatarId };
}

async function generateUniqueRoomCode(db) {
  for (let i = 0; i < 8; i++) {
    const code = genRoomCode();
    const res = await db.collection('rooms').where({ roomCode: code }).get();
    const hasActive = (res.data || []).some((r) => r.status !== 'CLOSED');
    if (!hasActive) return code;
  }
  return genRoomCode();
}

async function handleRoomManager(event, ctx) {
  const { openid, db, now = () => Date.now() } = ctx;
  if (!openid) {
    return { ok: false, error: '未获取到微信用户身份' };
  }

  const action = event.action;
  try {
    if (action === 'createRoom') {
      const config = normalizeConfig(event.config);
      const profile = event.profile || {};
      const roomId = genRoomId();
      const roomCode = await generateUniqueRoomCode(db);
      const ts = now();

      const roomDoc = {
        roomId,
        roomCode,
        hostOpenId: openid,
        status: 'WAITING',
        config,
        seats: [
          {
            seatIndex: 0,
            type: 'HUMAN',
            openid,
            nickName: String(profile.nickName || '茶馆主').slice(0, 16),
            avatarId: String(profile.avatarId || 'tea_01'),
            ready: true,
            online: true,
            autoPlay: false,
            cardCount: 0,
            playCount: 0,
            lastActionText: '',
            totalScore: 0,
          },
        ],
        roundNumber: 0,
        dealerSeat: 0,
        deckCount: 0,
        currentTurnSeat: 0,
        turnSeq: 0,
        turnDeadline: 0,
        lastPlay: null,
        passCount: 0,
        multiplier: 1,
        bombCount: 0,
        jokerBombCount: 0,
        winnerSeat: null,
        roundSummary: [],
        lastEmote: null,
        version: 1,
        updatedAt: ts,
      };

      await db.collection('rooms').doc(roomId).set({ data: roomDoc });
      return { ok: true, roomId, roomCode, openid };
    }

    if (action === 'joinRoom') {
      const roomCode = String(event.roomCode || '').trim();
      if (!/^\d{6}$/.test(roomCode)) {
        return { ok: false, error: '请输入 6 位数字房间号' };
      }
      const queryRes = await db.collection('rooms').where({ roomCode }).get();
      const active = (queryRes.data || []).find((r) => r.status !== 'CLOSED');
      if (!active) {
        return { ok: false, error: '未找到该房间或房间已解散' };
      }

      const roomId = active._id || active.roomId;
      const profile = event.profile || {};

      return await db.runTransaction(async (tx) => {
        const snap = await tx.collection('rooms').doc(roomId).get();
        const room = snap.data;
        if (room.status === 'CLOSED') {
          return { ok: false, error: '房间已解散' };
        }

        // 若已在座（断线重连）直接返回房间
        const existing = room.seats.find((s) => s.type === 'HUMAN' && s.openid === openid);
        if (existing) {
          existing.online = true;
          room.version += 1;
          room.updatedAt = now();
          await tx.collection('rooms').doc(roomId).set({ data: stripId(room) });
          return { ok: true, roomId, seatIndex: existing.seatIndex, openid };
        }

        if (room.status !== 'WAITING') {
          return { ok: false, error: '该桌已开局，暂无法中途加入' };
        }
        if (room.seats.length >= room.config.maxPlayers) {
          return { ok: false, error: '房间人数已满' };
        }

        const nextSeatIndex = room.seats.length;
        room.seats.push({
          seatIndex: nextSeatIndex,
          type: 'HUMAN',
          openid,
          nickName: String(profile.nickName || `茶客${nextSeatIndex + 1}`).slice(0, 16),
          avatarId: String(profile.avatarId || `tea_0${(nextSeatIndex % 8) + 1}`),
          ready: false,
          online: true,
          autoPlay: false,
          cardCount: 0,
          playCount: 0,
          lastActionText: '',
          totalScore: 0,
        });
        room.version += 1;
        room.updatedAt = now();
        await tx.collection('rooms').doc(roomId).set({ data: stripId(room) });
        return { ok: true, roomId, seatIndex: nextSeatIndex, openid };
      });
    }

    const roomId = String(event.roomId || '');
    if (!roomId) {
      return { ok: false, error: '缺少 roomId' };
    }

    if (action === 'addAi') {
      return await db.runTransaction(async (tx) => {
        const room = (await tx.collection('rooms').doc(roomId).get()).data;
        if (room.hostOpenId !== openid) {
          return { ok: false, error: '仅房主可添加 AI 补位' };
        }
        if (room.status !== 'WAITING') {
          return { ok: false, error: '仅等待阶段可增删 AI' };
        }
        if (room.seats.length >= room.config.maxPlayers) {
          return { ok: false, error: '座位已满' };
        }
        const aiProfile = pickAiProfile(room.seats);
        const seatIndex = room.seats.length;
        room.seats.push({
          seatIndex,
          type: 'AI',
          openid: `ai_${seatIndex}_${now()}`,
          nickName: aiProfile.nickName,
          avatarId: aiProfile.avatarId,
          ready: true,
          online: true,
          autoPlay: false,
          cardCount: 0,
          playCount: 0,
          lastActionText: '',
          totalScore: 0,
        });
        room.version += 1;
        room.updatedAt = now();
        await tx.collection('rooms').doc(roomId).set({ data: stripId(room) });
        return { ok: true, seatIndex };
      });
    }

    if (action === 'removeAi') {
      return await db.runTransaction(async (tx) => {
        const room = (await tx.collection('rooms').doc(roomId).get()).data;
        if (room.hostOpenId !== openid) {
          return { ok: false, error: '仅房主可移除 AI' };
        }
        if (room.status !== 'WAITING') {
          return { ok: false, error: '仅等待阶段可移除 AI' };
        }
        const targetIdx = Number(event.seatIndex);
        const target = room.seats[targetIdx];
        if (!target || target.type !== 'AI') {
          return { ok: false, error: '目标座位不是 AI' };
        }
        room.seats.splice(targetIdx, 1);
        room.seats = room.seats.map((s, i) => ({ ...s, seatIndex: i }));
        room.version += 1;
        room.updatedAt = now();
        await tx.collection('rooms').doc(roomId).set({ data: stripId(room) });
        return { ok: true };
      });
    }

    if (action === 'toggleReady') {
      return await db.runTransaction(async (tx) => {
        const room = (await tx.collection('rooms').doc(roomId).get()).data;
        const seat = room.seats.find((s) => s.type === 'HUMAN' && s.openid === openid);
        if (!seat) return { ok: false, error: '你不在该房间中' };
        seat.ready = Boolean(event.ready);
        room.version += 1;
        room.updatedAt = now();
        await tx.collection('rooms').doc(roomId).set({ data: stripId(room) });
        return { ok: true };
      });
    }

    if (action === 'leaveRoom') {
      return await db.runTransaction(async (tx) => {
        const room = (await tx.collection('rooms').doc(roomId).get()).data;
        const idx = room.seats.findIndex((s) => s.type === 'HUMAN' && s.openid === openid);
        if (idx === -1) return { ok: true };

        if (room.status === 'PLAYING') {
          // 对局中离开改为离线托管，避免整桌卡死
          room.seats[idx].online = false;
          room.seats[idx].autoPlay = true;
        } else {
          // 记录重排前的赢家与庄家 openid，重排后精准重映射索引（避免下局错庄）
          const prevWinnerOpenId =
            room.winnerSeat !== null && room.seats[room.winnerSeat]
              ? room.seats[room.winnerSeat].openid
              : null;
          const prevDealerOpenId =
            room.seats[room.dealerSeat] ? room.seats[room.dealerSeat].openid : null;

          room.seats.splice(idx, 1);
          const remainingHumans = room.seats.filter((s) => s.type === 'HUMAN');
          if (remainingHumans.length === 0) {
            room.status = 'CLOSED';
            room.seats = [];
            room.winnerSeat = null;
            room.dealerSeat = 0;
          } else {
            room.seats = room.seats.map((s, i) => ({ ...s, seatIndex: i }));
            if (room.hostOpenId === openid) {
              room.hostOpenId = remainingHumans[0].openid;
              remainingHumans[0].ready = true;
            }
            if (prevWinnerOpenId !== null) {
              const newWinnerIdx = room.seats.findIndex((s) => s.openid === prevWinnerOpenId);
              room.winnerSeat = newWinnerIdx >= 0 ? newWinnerIdx : null;
            }
            if (prevDealerOpenId !== null) {
              const newDealerIdx = room.seats.findIndex((s) => s.openid === prevDealerOpenId);
              room.dealerSeat = newDealerIdx >= 0 ? newDealerIdx : 0;
            }
          }
        }
        room.version += 1;
        room.updatedAt = now();
        await tx.collection('rooms').doc(roomId).set({ data: stripId(room) });
        return { ok: true };
      });
    }

    return { ok: false, error: `不支持的操作：${action}` };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : '房间操作失败' };
  }
}

module.exports = { handleRoomManager };
