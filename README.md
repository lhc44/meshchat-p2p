# MeshChat · 零服务器 WebRTC P2P 加密聊天室

一个**纯前端、零后端、无数据库**的去中心化点对点（P2P）聊天室实验项目。直接部署在 GitHub Pages 上即可运行。

## 核心特性

- **真正零服务器**：没有自己的后端服务与数据库，纯静态 HTML/CSS/JS，推送到 GitHub Pages 即可免费托管。
- **WebRTC 点对点直连**：基于 [Trystero](https://trystero.dev) 借助公共去中心化信令网络（支持 **MQTT / Nostr / BitTorrent** 一键切换）完成握手；连接建立后，所有消息、图片、文件直接通过浏览器 WebRTC DTLS 加密通道点对点传输。
- **支持发图与文件直传**：点击回形针选择文件，或在输入框直接 `Ctrl+V` 粘贴截图，P2P 直传给房间内所有在线节点。
- **房间暗号与邀请链接**：支持设置房间密码（加密信令握手），支持一键复制带房间号的邀请链接。
- **断线轻量同步 + 阅后即焚**：新节点加入时，在线节点会自动同步最近 30 条内存聊天记录；当所有人都离开房间后，记录彻底消失不留痕。

## 本地快速测试

> 注意：浏览器对 ES Modules 和 WebRTC 加密有安全上下文要求，请通过本地 HTTP 服务打开（不要直接双击 `file://`）。

任选一种方式启动本地静态服务：

```bash
# 方式 1：Python 3
python -m http.server 8080

# 方式 2：Node.js
npx serve -l 8080
```

然后打开浏览器访问 `http://localhost:8080`，**同时打开两个标签页**输入相同房间号，即可亲眼看到两个浏览器节点直接建立 P2P 连接并互相收发消息和图片！

## 1 分钟部署到 GitHub Pages

1. 在 GitHub 上新建一个公开仓库（例如 `meshchat`）。
2. 将本项目推送到仓库：
   ```bash
   git init
   git add .
   git commit -m "init serverless p2p chatroom"
   git branch -M main
   git remote add origin https://github.com/<你的用户名>/<仓库名>.git
   git push -u origin main
   ```
3. 打开 GitHub 仓库页面 → **Settings** → **Pages**：
   - **Source** 选择 `Deploy from a branch`
   - **Branch** 选择 `main` 和 `/ (root)`，点击 **Save**。
4. 等待约 1 分钟，访问 `https://<你的用户名>.github.io/<仓库名>/` 即可邀请朋友跨网络测试！

## 常见问题

- **连不上好友怎么办？**
  - 默认使用 **MQTT** 公共信令节点（国内连通率较高），如果偶尔拥堵，可以在登录页切换为 **Nostr** 或 **BitTorrent**（双方需选择相同的信令网络和房间号）。
  - 极少数严格的企业内网或对称型 NAT 可能会阻止纯 WebRTC 打洞。
