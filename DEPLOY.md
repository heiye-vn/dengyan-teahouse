# 瞪眼茶馆 — 微信开发者工具导入与云开发部署清单

本项目默认带有占位配置：**不配置云开发即可直接畅玩 2–8 人单机 AI 对战**；如需与微信好友真机开房联机，按下面 6 步一次性配好即可。

---

## 第一步：填入个人小程序 AppID
1. 打开微信开发者工具，选择 **导入项目**，目录指向本仓库根目录 `dengyan-teahouse`。
2. 编辑根目录 `project.config.json`，将 `"appid": "wxxxxxxxxxxxxxxxxx"` 替换为你的**正式个人微信小程序 AppID**（测试号不支持云开发）。

## 第二步：开通并获取微信云开发环境 ID
1. 在微信开发者工具顶部工具栏点击 **「云开发」**，查看已有环境或新建一个云环境，复制你的环境 ID（形如 `cloud1-xxxxxxxx`）。
2. 打开 `miniprogram/config/env.ts`，将：
   ```ts
   export const CLOUD_ENV_ID = 'your-cloud-env-id';
   ```
   替换为你的真实环境 ID。

## 第三步：创建 3 个云数据库集合并配置防偷牌安全规则
在「云开发控制台 → 数据库」中依次新建以下 **3 个集合**，并分别在每个集合的「权限设置 → 自定义安全规则」中粘贴对应 JSON（同步存于 `cloudfunctions/db-rules.json`）：

1. 集合 **`rooms`**（公开牌桌状态，客户端只读、云函数可写）：
   ```json
   { "read": "auth != null", "write": false }
   ```
   > 建议为 `rooms` 集合添加索引：`roomCode`（升序）+ `status`（升序），加速输房号入座。

2. 集合 **`player_hands`**（私有手牌，仅本人可读、云函数可写，防抓包偷牌）：
   ```json
   { "read": "doc._openid == auth.openid", "write": false }
   ```

3. 集合 **`room_secrets`**（服务端绝密牌堆与 AI 手牌，客户端完全不可见）：
   ```json
   { "read": false, "write": false }
   ```

## 第四步：上传并部署 2 个云函数
在微信开发者工具左侧文件树中：
1. 确保已在根目录执行过 `npm run sync-engine`（仓库默认已包含最新编译产物 `cloudfunctions/gameAction/engine/index.js`）。
2. 右键 `cloudfunctions/roomManager` → 选择 **「上传并部署：云端安装依赖」**。
3. 右键 `cloudfunctions/gameAction` → 选择 **「上传并部署：云端安装依赖」**。

## 第五步：构建预览与发给好友联机
1. 点击微信开发者工具顶部 **「上传」**，填写版本号与备注。
2. 登录 [微信公众平台](https://mp.weixin.qq.com) → **管理 → 版本管理**，将刚上传的开发版本设为 **「体验版」**。
3. 在 **管理 → 成员管理 → 体验成员** 中添加好友微信号（个人体验版支持最多 15 位体验成员），将体验版二维码或房间邀请卡片发给好友，即可随时扫码进茶馆开局。

---

## 日常开发常用命令
- `npm run sync-engine`：修改 `shared/engine/` 后同步编译到小程序与云函数两端
- `npm test`：运行全套规则、AI、云函数事务与前端服务测试
- `npm run typecheck`：全仓 TypeScript 类型检查
- `npm run verify`：一键执行同步 + 类型检查 + 全量测试
