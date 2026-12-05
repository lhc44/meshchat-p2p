// MeshChat - Serverless WebRTC P2P Chatroom (powered by Trystero v0.20.0)

const APP_ID = 'meshchat-serverless-p2p-v1';
const MAX_FILE_BYTES = 15 * 1024 * 1024; // 15MB
const MAX_HISTORY = 30;

const STRATEGY_URLS = {
  mqtt: 'https://esm.sh/trystero@0.20.0/mqtt',
  nostr: 'https://esm.sh/trystero@0.20.0/nostr',
  torrent: 'https://esm.sh/trystero@0.20.0/torrent',
};

const STRATEGY_LABELS = {
  mqtt: 'MQTT 节点',
  nostr: 'Nostr 中继',
  torrent: 'BitTorrent',
};

// ===== DOM Elements =====
const lobbyView = document.getElementById('lobby-view');
const chatView = document.getElementById('chat-view');
const joinForm = document.getElementById('join-form');
const nicknameInput = document.getElementById('nickname-input');
const roomInput = document.getElementById('room-input');
const passwordInput = document.getElementById('password-input');
const strategySelect = document.getElementById('strategy-select');
const randomRoomBtn = document.getElementById('random-room-btn');
const joinBtn = document.getElementById('join-btn');

const lobbyThemeBtn = document.getElementById('lobby-theme-btn');
const chatThemeBtn = document.getElementById('chat-theme-btn');

const sidebar = document.getElementById('sidebar');
const sidebarBackdrop = document.getElementById('sidebar-backdrop');
const openSidebarBtn = document.getElementById('open-sidebar-btn');
const closeSidebarBtn = document.getElementById('close-sidebar-btn');
const headerPeersPill = document.getElementById('header-peers-pill');
const mobilePeerCountEl = document.getElementById('mobile-peer-count');

const statusDot = document.getElementById('status-dot');
const roomTitleEl = document.getElementById('room-title');
const headerRoomNameEl = document.getElementById('header-room-name');
const connectionStatusEl = document.getElementById('connection-status');
const metaStrategyEl = document.getElementById('meta-strategy');
const metaSelfIdEl = document.getElementById('meta-self-id');
const metaCryptoEl = document.getElementById('meta-crypto');
const peerCountEl = document.getElementById('peer-count');
const peerListEl = document.getElementById('peer-list');
const copyLinkBtn = document.getElementById('copy-link-btn');
const headerCopyBtn = document.getElementById('header-copy-btn');
const leaveBtn = document.getElementById('leave-btn');

const dropZone = document.getElementById('drop-zone');
const dropOverlay = document.getElementById('drop-overlay');
const messagesEl = document.getElementById('messages');
const emptyStateEl = document.getElementById('empty-state');
const emptyCopyBtn = document.getElementById('empty-copy-btn');
const emptyNewtabBtn = document.getElementById('empty-newtab-btn');

const typingBarEl = document.getElementById('typing-bar');
const messageInput = document.getElementById('message-input');
const sendBtn = document.getElementById('send-btn');
const attachBtn = document.getElementById('attach-btn');
const fileInput = document.getElementById('file-input');
const emojiToggleBtn = document.getElementById('emoji-toggle-btn');
const emojiPopover = document.getElementById('emoji-popover');

const lightbox = document.getElementById('lightbox');
const lightboxImg = document.getElementById('lightbox-img');
const toastEl = document.getElementById('toast');

// ===== App State =====
let room = null;
let myPeerId = '';
let myNickname = '';
let currentRoomId = '';
let currentStrategy = 'mqtt';
let hasPassword = false;

let sendProfileAction = null;
let sendChatAction = null;
let sendFileAction = null;
let sendTypingAction = null;
let sendSyncAction = null;

const peers = new Map(); // peerId -> { name }
const seenMessageIds = new Set();
const textHistory = []; // 最近 30 条文字消息用于同步给新成员
const typingPeers = new Map(); // peerId -> timeoutId
let lastTypingSentAt = 0;
let toastTimer = null;
let dragCounter = 0;

// ===== Theme =====
function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('meshchat_theme', theme);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', theme === 'light' ? '#f3f6fc' : '#080c14');
  }
}

function toggleTheme() {
  const cur = document.documentElement.getAttribute('data-theme') || 'dark';
  applyTheme(cur === 'dark' ? 'light' : 'dark');
}

// ===== Sidebar (Mobile Drawer) =====
function openSidebar() {
  sidebar.classList.add('open');
  sidebarBackdrop.classList.remove('hidden');
}

function closeSidebar() {
  sidebar.classList.remove('open');
  sidebarBackdrop.classList.add('hidden');
}

// ===== Utils =====
function randomNickname() {
  const adj = ['量子', '霓虹', '赛博', '星际', '暗夜', '极光', '隐匿', '脉冲', '节点', '浮游'];
  const noun = ['旅人', '极客', '猫头鹰', '信使', '黑客', '漫游者', '信号', '行者', '狐狸', '观察者'];
  return adj[Math.floor(Math.random() * adj.length)] + noun[Math.floor(Math.random() * noun.length)] + Math.floor(10 + Math.random() * 89);
}

function randomRoomCode() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let out = 'room-';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function hashColor(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  const hue = Math.abs(hash) % 360;
  return `hsl(${hue}, 65%, 48%)`;
}

function shortId(id) {
  if (!id) return '------';
  return id.slice(0, 8);
}

function formatTime(ts) {
  const d = new Date(ts);
  return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function makeMsgId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function showToast(text) {
  toastEl.textContent = text;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 2600);
}

function scrollToBottom() {
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function hideEmptyState() {
  if (emptyStateEl) {
    emptyStateEl.classList.add('hidden');
  }
}

// ===== UI Rendering =====
function renderPeers() {
  peerListEl.innerHTML = '';

  const all = [
    { id: myPeerId, name: `${myNickname}（我）`, isSelf: true },
    ...Array.from(peers.entries()).map(([id, info]) => ({
      id,
      name: info.name || `节点-${shortId(id)}`,
      isSelf: false,
    })),
  ];

  const countStr = String(all.length);
  peerCountEl.textContent = countStr;
  if (mobilePeerCountEl) mobilePeerCountEl.textContent = countStr;

  for (const item of all) {
    const li = document.createElement('li');
    li.className = `peer-item${item.isSelf ? ' is-self' : ''}`;

    const avatar = document.createElement('div');
    avatar.className = 'avatar';
    avatar.style.background = hashColor(item.id || item.name);
    avatar.textContent = item.name.slice(0, 1).toUpperCase();

    const infoDiv = document.createElement('div');
    infoDiv.className = 'peer-info';

    const nameDiv = document.createElement('div');
    nameDiv.className = 'peer-name';
    nameDiv.textContent = item.name;

    const idDiv = document.createElement('div');
    idDiv.className = 'peer-id';
    idDiv.textContent = `ID: ${shortId(item.id)}`;

    infoDiv.appendChild(nameDiv);
    infoDiv.appendChild(idDiv);
    li.appendChild(avatar);
    li.appendChild(infoDiv);
    peerListEl.appendChild(li);
  }

  if (peers.size > 0) {
    statusDot.className = 'status-dot online';
    connectionStatusEl.textContent = `已与 ${peers.size} 个节点建立 P2P 加密直连`;
    hideEmptyState();
  } else {
    statusDot.className = 'status-dot connecting';
    connectionStatusEl.textContent = '已接入信令网络，等待好友加入同一房间...';
  }
}

function appendSystemMessage(text) {
  hideEmptyState();
  const div = document.createElement('div');
  div.className = 'sys-msg';
  div.textContent = text;
  messagesEl.appendChild(div);
  scrollToBottom();
}

function appendTextMessage({ id, text, author, ts, isSelf }) {
  if (seenMessageIds.has(id)) return;
  seenMessageIds.add(id);
  hideEmptyState();

  textHistory.push({ id, text, author, ts });
  if (textHistory.length > MAX_HISTORY) {
    textHistory.shift();
  }

  const row = document.createElement('div');
  row.className = `msg-row ${isSelf ? 'self' : 'peer'}`;

  const meta = document.createElement('div');
  meta.className = 'msg-meta';

  const authorSpan = document.createElement('span');
  authorSpan.className = 'msg-author';
  authorSpan.textContent = author;

  const timeSpan = document.createElement('span');
  timeSpan.textContent = formatTime(ts);

  meta.appendChild(authorSpan);
  meta.appendChild(timeSpan);

  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble';
  bubble.textContent = text;

  row.appendChild(meta);
  row.appendChild(bubble);
  messagesEl.appendChild(row);
  scrollToBottom();
}

function appendFileMessage({ id, blob, name, type, size, author, ts, isSelf }) {
  if (seenMessageIds.has(id)) return;
  seenMessageIds.add(id);
  hideEmptyState();

  const url = URL.createObjectURL(blob);

  const row = document.createElement('div');
  row.className = `msg-row ${isSelf ? 'self' : 'peer'}`;

  const meta = document.createElement('div');
  meta.className = 'msg-meta';

  const authorSpan = document.createElement('span');
  authorSpan.className = 'msg-author';
  authorSpan.textContent = author;

  const timeSpan = document.createElement('span');
  timeSpan.textContent = formatTime(ts);

  meta.appendChild(authorSpan);
  meta.appendChild(timeSpan);

  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble';

  if (type && type.startsWith('image/')) {
    const img = document.createElement('img');
    img.className = 'msg-image';
    img.src = url;
    img.alt = name || '图片';
    img.addEventListener('click', () => {
      lightboxImg.src = url;
      lightbox.classList.remove('hidden');
    });
    bubble.appendChild(img);
  } else {
    const card = document.createElement('div');
    card.className = 'file-card';

    const icon = document.createElement('div');
    icon.className = 'file-icon';
    icon.textContent = '📎';

    const info = document.createElement('div');
    info.className = 'file-info';

    const nameEl = document.createElement('div');
    nameEl.className = 'file-name';
    nameEl.textContent = name || '未知文件';

    const sizeEl = document.createElement('div');
    sizeEl.className = 'file-size';
    sizeEl.textContent = `${formatSize(size)} · P2P 直传`;

    info.appendChild(nameEl);
    info.appendChild(sizeEl);

    const dl = document.createElement('a');
    dl.className = 'file-dl';
    dl.href = url;
    dl.download = name || 'file';
    dl.textContent = '下载';

    card.appendChild(icon);
    card.appendChild(info);
    card.appendChild(dl);
    bubble.appendChild(card);
  }

  row.appendChild(meta);
  row.appendChild(bubble);
  messagesEl.appendChild(row);
  scrollToBottom();
}

function renderTypingBar() {
  const names = Array.from(typingPeers.keys()).map((id) => peers.get(id)?.name || `节点-${shortId(id)}`);
  typingBarEl.textContent = names.length === 0 ? '' : `${names.join('、')} 正在输入...`;
}

// ===== P2P Core =====
async function enterRoom({ nickname, roomId, password, strategy }) {
  joinBtn.disabled = true;
  const origBtnHtml = joinBtn.innerHTML;
  joinBtn.textContent = '正在连接去中心化网络...';

  try {
    const modUrl = STRATEGY_URLS[strategy] || STRATEGY_URLS.mqtt;
    const { joinRoom, selfId } = await import(modUrl);

    myPeerId = selfId;
    myNickname = nickname;
    currentRoomId = roomId;
    currentStrategy = strategy;
    hasPassword = Boolean(password);

    localStorage.setItem('meshchat_nick', nickname);

    const config = { appId: APP_ID };
    if (password) {
      config.password = password;
    }

    room = joinRoom(config, roomId);

    const [sendProfile, onProfile] = room.makeAction('profile');
    const [sendChat, onChat] = room.makeAction('chat');
    const [sendFile, onFile] = room.makeAction('file');
    const [sendTyping, onTyping] = room.makeAction('typing');
    const [sendSync, onSync] = room.makeAction('sync');

    sendProfileAction = sendProfile;
    sendChatAction = sendChat;
    sendFileAction = sendFile;
    sendTypingAction = sendTyping;
    sendSyncAction = sendSync;

    room.onPeerJoin((peerId) => {
      if (!peers.has(peerId)) {
        peers.set(peerId, { name: `节点-${shortId(peerId)}` });
      }
      renderPeers();

      sendProfile({ name: myNickname }, peerId);
      if (textHistory.length > 0) {
        sendSync({ history: textHistory }, peerId);
      }
    });

    room.onPeerLeave((peerId) => {
      const info = peers.get(peerId);
      const name = info ? info.name : `节点-${shortId(peerId)}`;
      peers.delete(peerId);
      clearTimeout(typingPeers.get(peerId));
      typingPeers.delete(peerId);
      renderTypingBar();
      renderPeers();
      appendSystemMessage(`${name} 断开了 P2P 连接`);
    });

    onProfile((data, peerId) => {
      const prev = peers.get(peerId);
      const isNewNamed = !prev || prev.name.startsWith('节点-');
      peers.set(peerId, { name: String(data?.name || `节点-${shortId(peerId)}`).slice(0, 24) });
      renderPeers();
      if (isNewNamed) {
        appendSystemMessage(`${peers.get(peerId).name} 已通过 WebRTC 直连进入房间`);
      }
    });

    onChat((data, peerId) => {
      if (!data || typeof data.text !== 'string') return;
      const author = peers.get(peerId)?.name || data.author || `节点-${shortId(peerId)}`;
      appendTextMessage({
        id: data.id || makeMsgId(),
        text: data.text,
        author,
        ts: data.ts || Date.now(),
        isSelf: false,
      });
      clearTimeout(typingPeers.get(peerId));
      typingPeers.delete(peerId);
      renderTypingBar();
    });

    onSync((data) => {
      if (!data || !Array.isArray(data.history)) return;
      let added = 0;
      for (const msg of data.history) {
        if (msg && msg.id && !seenMessageIds.has(msg.id) && typeof msg.text === 'string') {
          appendTextMessage({
            id: msg.id,
            text: msg.text,
            author: msg.author || '匿名节点',
            ts: msg.ts || Date.now(),
            isSelf: false,
          });
          added++;
        }
      }
      if (added > 0) {
        appendSystemMessage(`已从在线节点同步最近 ${added} 条历史消息`);
      }
    });

    onFile((buffer, peerId, metadata) => {
      const meta = metadata || {};
      const blob = new Blob([buffer], { type: meta.type || 'application/octet-stream' });
      const author = peers.get(peerId)?.name || meta.author || `节点-${shortId(peerId)}`;
      appendFileMessage({
        id: meta.id || makeMsgId(),
        blob,
        name: meta.name || 'file',
        type: meta.type || '',
        size: meta.size || blob.size,
        author,
        ts: meta.ts || Date.now(),
        isSelf: false,
      });
    });

    onTyping((_, peerId) => {
      clearTimeout(typingPeers.get(peerId));
      typingPeers.set(
        peerId,
        setTimeout(() => {
          typingPeers.delete(peerId);
          renderTypingBar();
        }, 2500)
      );
      renderTypingBar();
    });

    // 更新聊天室界面
    roomTitleEl.textContent = roomId;
    headerRoomNameEl.textContent = `# ${roomId}`;
    metaStrategyEl.textContent = STRATEGY_LABELS[strategy] || strategy;
    metaSelfIdEl.textContent = shortId(myPeerId);
    metaCryptoEl.textContent = password ? 'DTLS + 暗号加密' : 'WebRTC DTLS';

    // 清空旧消息但保留 emptyState 节点
    Array.from(messagesEl.children).forEach((child) => {
      if (child !== emptyStateEl) child.remove();
    });
    emptyStateEl.classList.remove('hidden');

    peers.clear();
    seenMessageIds.clear();
    textHistory.length = 0;
    renderPeers();

    lobbyView.classList.add('hidden');
    chatView.classList.remove('hidden');

    window.history.replaceState(
      null,
      '',
      `#room=${encodeURIComponent(roomId)}&net=${encodeURIComponent(strategy)}`
    );

    messageInput.focus();
  } catch (err) {
    console.error(err);
    showToast(`连接失败：${err.message || '请尝试切换其他信令网络'}`);
  } finally {
    joinBtn.disabled = false;
    joinBtn.innerHTML = origBtnHtml;
  }
}

function leaveRoom() {
  if (room) {
    room.leave();
    room = null;
  }
  peers.clear();
  typingPeers.forEach((t) => clearTimeout(t));
  typingPeers.clear();
  renderTypingBar();
  closeSidebar();
  emojiPopover.classList.add('hidden');

  chatView.classList.add('hidden');
  lobbyView.classList.remove('hidden');
}

function handleSendText() {
  const text = messageInput.value.trim();
  if (!text || !room || !sendChatAction) return;

  const payload = {
    id: makeMsgId(),
    text,
    author: myNickname,
    ts: Date.now(),
  };

  sendChatAction(payload);
  appendTextMessage({ ...payload, isSelf: true });

  messageInput.value = '';
  messageInput.style.height = 'auto';
  emojiPopover.classList.add('hidden');
}

async function handleSendFile(file) {
  if (!file || !room || !sendFileAction) return;
  if (file.size > MAX_FILE_BYTES) {
    showToast(`文件过大，P2P 直传建议控制在 ${formatSize(MAX_FILE_BYTES)} 以内`);
    return;
  }

  const meta = {
    id: makeMsgId(),
    name: file.name || `image-${Date.now()}.png`,
    type: file.type || 'application/octet-stream',
    size: file.size,
    author: myNickname,
    ts: Date.now(),
  };

  const buffer = await file.arrayBuffer();
  appendFileMessage({ ...meta, blob: file, isSelf: true });

  if (peers.size === 0) {
    showToast('当前房间暂无其他在线节点，文件仅本地展示');
    return;
  }

  try {
    await sendFileAction(buffer, null, meta);
    showToast(`已通过 P2P 直传发送：${meta.name}`);
  } catch (err) {
    console.error(err);
    showToast('文件 P2P 传输失败，请重试');
  }
}

async function copyInviteLink() {
  const url = window.location.href;
  try {
    await navigator.clipboard.writeText(url);
    showToast(hasPassword ? '链接已复制（请另行告知好友房间暗号）' : '邀请链接已复制，发给好友即可直连！');
  } catch {
    showToast('复制失败，请直接复制浏览器地址栏链接');
  }
}

// ===== Event Listeners =====
lobbyThemeBtn.addEventListener('click', toggleTheme);
chatThemeBtn.addEventListener('click', toggleTheme);

joinForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const nickname = nicknameInput.value.trim() || randomNickname();
  const roomId = roomInput.value.trim();
  const password = passwordInput.value;
  const strategy = strategySelect.value;

  if (!roomId) {
    showToast('请输入房间号');
    return;
  }
  enterRoom({ nickname, roomId, password, strategy });
});

randomRoomBtn.addEventListener('click', () => {
  roomInput.value = randomRoomCode();
});

sendBtn.addEventListener('click', handleSendText);

messageInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    handleSendText();
  }
});

messageInput.addEventListener('input', () => {
  messageInput.style.height = 'auto';
  messageInput.style.height = `${Math.min(messageInput.scrollHeight, 120)}px`;

  if (sendTypingAction && peers.size > 0 && Date.now() - lastTypingSentAt > 1500) {
    lastTypingSentAt = Date.now();
    sendTypingAction(true);
  }
});

// 粘贴截图发送
messageInput.addEventListener('paste', (e) => {
  const items = e.clipboardData?.items;
  if (!items) return;
  for (const item of items) {
    if (item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) {
        e.preventDefault();
        handleSendFile(file);
        return;
      }
    }
  }
});

// 拖拽文件直传
dropZone.addEventListener('dragenter', (e) => {
  e.preventDefault();
  dragCounter++;
  dropOverlay.classList.remove('hidden');
});

dropZone.addEventListener('dragover', (e) => {
  e.preventDefault();
});

dropZone.addEventListener('dragleave', () => {
  dragCounter--;
  if (dragCounter <= 0) {
    dragCounter = 0;
    dropOverlay.classList.add('hidden');
  }
});

dropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  dragCounter = 0;
  dropOverlay.classList.add('hidden');
  const file = e.dataTransfer?.files?.[0];
  if (file) handleSendFile(file);
});

attachBtn.addEventListener('click', () => fileInput.click());

fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0];
  if (file) handleSendFile(file);
  fileInput.value = '';
});

// 快捷表情
emojiToggleBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  emojiPopover.classList.toggle('hidden');
});

emojiPopover.addEventListener('click', (e) => {
  const btn = e.target.closest('.emoji-btn');
  if (!btn) return;
  messageInput.value += btn.textContent;
  messageInput.focus();
  emojiPopover.classList.add('hidden');
});

document.addEventListener('click', (e) => {
  if (!emojiPopover.contains(e.target) && e.target !== emojiToggleBtn) {
    emojiPopover.classList.add('hidden');
  }
});

copyLinkBtn.addEventListener('click', copyInviteLink);
headerCopyBtn.addEventListener('click', copyInviteLink);
emptyCopyBtn.addEventListener('click', copyInviteLink);
emptyNewtabBtn.addEventListener('click', () => {
  window.open(window.location.href, '_blank', 'noopener');
});

leaveBtn.addEventListener('click', leaveRoom);

openSidebarBtn.addEventListener('click', openSidebar);
headerPeersPill.addEventListener('click', openSidebar);
closeSidebarBtn.addEventListener('click', closeSidebar);
sidebarBackdrop.addEventListener('click', closeSidebar);

lightbox.addEventListener('click', () => lightbox.classList.add('hidden'));

// ===== Init =====
function initApp() {
  const savedTheme = localStorage.getItem('meshchat_theme') || 'dark';
  applyTheme(savedTheme);

  nicknameInput.value = localStorage.getItem('meshchat_nick') || randomNickname();

  const hash = window.location.hash.replace(/^#/, '');
  if (hash) {
    const params = new URLSearchParams(hash);
    const roomParam = params.get('room');
    const netParam = params.get('net');
    if (roomParam) roomInput.value = roomParam;
    if (netParam && STRATEGY_URLS[netParam]) strategySelect.value = netParam;
  }

  if (!roomInput.value) {
    roomInput.value = 'demo-p2p-room';
  }
}

initApp();
