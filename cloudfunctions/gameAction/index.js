const cloud = require('wx-server-sdk');
const { handleGameAction } = require('./handler');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const db = cloud.database();
  return handleGameAction(event || {}, { openid: OPENID, db, now: () => Date.now() });
};
