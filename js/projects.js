/* ============================================================
 * 專案資料檔 —— 未來的專案都在這裡登錄
 * ============================================================
 * 新增專案：複製一個物件，改欄位即可。地標會自動在沙盤上長出來。
 *
 * 欄位說明：
 *   id      檔案編號（顯示用，也做 deep link：#PRJ-XXX）
 *   slug    顯示名稱（mono 小字）
 *   title   主標題（大字）
 *   zh      繁體中文一句話
 *   desc    英文描述（資訊索引，沿用 repo description）
 *   tags    技術棧
 *   year    年份
 *   status  LIVE / ACTIVE / IDLE（會決定狀態點的顏色）
 *   links   github / demo / 其他外連（沒有的欄位留空字串）
 *   landmark 沙盤節點設定（統一測繪底座 + 2D 全息符號投影）：
 *     icon      符號類型：roster | signal | fleet | placeprint | rubbing | automation | honeypot | securitykey
 *     pos       座標 [x, z]（以沙盤中心為原點，地面為 y=0）
 *     holoY     全息板中心懸浮高度（預設 9.0，可微調錯落層次）
 *     scale     縮放（預設 1）
 *     clearance 周圍填充物的淨空半徑（預設 5.5）
 * ============================================================ */

window.PROJECTS = [
  {
    id: "PRJ-001",
    slug: "r1999-roster",
    title: "R1999 Roster",
    zh: "《重返未來：1999》的角色收集追蹤器——點擊標記持有狀態、追蹤塑造等級、多語言搜尋，並以圖片或連結匯出收藏清單。",
    desc: "Character collection tracker for Reverse: 1999 — mark owned, track Portray levels, search across languages, and share via image or link.",
    tags: ["React", "TypeScript", "Zustand", "Vite", "GitHub Pages"],
    year: "2026",
    status: "LIVE",
    links: {
      github: "https://github.com/UnderLotus/r1999-roster",
      demo: "https://underlotus.github.io/r1999-roster/"
    },
    landmark: {
      icon: "roster",
      pos: [-17, 48],
      holoY: 8.3,
      clearance: 5.5
    }
  },
  {
    id: "PRJ-002",
    slug: "reverse1999-code-bot",
    title: "R1999 Code Bot",
    zh: "《重返未來：1999》兌換碼監控機器人——自動掃描公開來源、透過 LLM 抽取有效序號並去重後發布到 Bluesky。",
    desc: "Monitors public Reverse: 1999 code sources, extracts active codes with an LLM, deduplicates in SQLite, and posts to Bluesky.",
    tags: ["Python", "SQLite", "Docker", "Bluesky API"],
    year: "2026",
    status: "ACTIVE",
    links: {
      github: "https://github.com/UnderLotus/reverse1999-code-bot",
      demo: "https://bsky.app/profile/r1999-code-kanban.bsky.social"
    },
    landmark: {
      icon: "signal",
      pos: [6, 54],
      holoY: 9.7,
      clearance: 5.5
    }
  },
  {
    id: "PRJ-003",
    slug: "r1999-timekeeper-fleet",
    title: "R1999 Timekeeper Fleet",
    zh: "《重返未來：1999》角色、心相與隊伍配置管理工具——記錄養成狀態、組建隊伍，並透過連結或圖片分享配置。",
    desc: "Organize Reverse: 1999 characters, psychubes, and team configurations, then share via link or image.",
    tags: ["React", "TypeScript", "Zustand", "Vite", "GitHub Pages"],
    year: "2026",
    status: "LIVE",
    links: {
      github: "https://github.com/UnderLotus/r1999-timekeeper-fleet",
      demo: "https://underlotus.github.io/r1999-timekeeper-fleet/"
    },
    landmark: {
      icon: "fleet",
      pos: [21, 41],
      holoY: 8.5,
      clearance: 5.5
    }
  },
  {
    id: "PRJ-004",
    slug: "placeprint",
    title: "Placeprint",
    zh: "貼上 Google Maps 連結擷取地點資訊，搭配照片製作可調整版面的地點相片卡。",
    desc: "Extract place details from Google Maps links and turn your photos into shareable Placeprints.",
    tags: ["TypeScript", "Vite", "GitHub Pages"],
    year: "2026",
    status: "LIVE",
    links: {
      github: "https://github.com/UnderLotus/Placeprint",
      demo: "https://underlotus.github.io/Placeprint/"
    },
    landmark: {
      icon: "placeprint",
      pos: [-13, 22],
      holoY: 9.4,
      clearance: 5.5
    }
  },
  {
    id: "PRJ-005",
    slug: "r1999-rubbing",
    title: "R1999 Box Rubbing",
    zh: "《重返未來：1999》角色與心相截圖辨識工具——上傳 Box 截圖自動辨識持有項目，並一鍵匯入 Roster 或 Fleet。",
    desc: "Screenshot recognizer for Reverse: 1999 characters and psychubes with one-click import to Roster or Fleet.",
    tags: ["React", "TypeScript", "Vite", "ONNX", "GitHub Pages"],
    year: "2026",
    status: "LIVE",
    links: {
      github: "https://github.com/UnderLotus/r1999-rubbing",
      demo: "https://underlotus.github.io/r1999-rubbing/"
    },
    landmark: {
      icon: "rubbing",
      pos: [4, 32],
      holoY: 8.3,
      clearance: 5.5
    }
  },
  {
    id: "PRJ-006",
    slug: "endfield-aic",
    title: "Endfield AIC",
    zh: "《明日方舟：終末地》輕量 Go 背景自動化工具——支援多帳號每日簽到、自動領取禮包碼與 Discord Webhook 通知。",
    desc: "Lightweight Go daemon for Arknights: Endfield daily check-in, gift-code redemption, and Discord notifications.",
    tags: ["Go", "Docker", "Automation"],
    year: "2026",
    status: "ACTIVE",
    links: {
      github: "https://github.com/UnderLotus/endfield-aic",
      demo: ""
    },
    landmark: {
      icon: "automation",
      pos: [20, 26],
      holoY: 9.9,
      clearance: 5.5
    }
  },
  {
    id: "PRJ-007",
    slug: "rabbitpot",
    title: "RabbitPot",
    zh: "區域網路輕量 Go 被動式多誘餌蜜罐——以多個低互動 macvlan 容器模擬常見設備，並推送 Discord／Telegram 告警。",
    desc: "Lightweight Go passive multi-decoy LAN honeypot with Discord/Telegram alerts.",
    tags: ["Go", "Docker", "macvlan", "Security"],
    year: "2026",
    status: "ACTIVE",
    links: {
      github: "https://github.com/UnderLotus/RabbitPot",
      demo: ""
    },
    landmark: {
      icon: "honeypot",
      pos: [29, 52],
      holoY: 9.1,
      clearance: 5.5
    }
  },
  {
    id: "PRJ-008",
    slug: "bloodkey-rp2350",
    title: "Bloodkey-rp2350",
    zh: "以實驗性 Blood 語言為 RP2350（RISC-V）實作的 FIDO2／CTAP2 USB 安全金鑰韌體——支援 ClientPIN、Passkey 與形式化驗證。",
    desc: "Experimental FIDO2/CTAP2 USB security key firmware in Blood 0.0.24 for RP2350 Hazard3 (RISC-V).",
    tags: ["Blood", "C", "RISC-V", "FIDO2"],
    year: "2026",
    status: "ACTIVE",
    links: {
      github: "https://github.com/UnderLotus/bloodkey-rp2350",
      demo: ""
    },
    landmark: {
      icon: "securitykey",
      pos: [-21, 33],
      holoY: 8.9,
      clearance: 5.5
    }
  }
];

/* 未登錄區：留白是誠實的。未來若要把翻譯／影片等另一身分的作品
 * 登錄進來，把 UNMAPPED.hidden 設為 false，並加入上面的 PROJECTS。 */
window.UNMAPPED = {
  hidden: false,
  pos: [-29, 58],
  label: "UNMAPPED",
  note: "未登錄 · 留白待續"
};

window.SITE = {
  name: "underlotus",
  role: "AGENTIC CODER · TAIWAN",
  coordinate: "N25.165 · E121.553",
  timezone: "Asia/Taipei",
  github: "https://github.com/UnderLotus",
  year: "2026"
};
