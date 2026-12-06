// 由 scripts/gen-tokens.js 自 design/tokens.json 產生，請勿手改。
// 來源：居家倉管 v1（Claude Design 原型（17 個畫面）萃取，2026-11-12）

export const colors = {
  "light": {
    "bg": "#F5F6F4",
    "surface": "#FFFFFF",
    "surfaceSubtle": "#F1F3F1",
    "segment": "#E9ECE9",
    "border": "#E3E6E3",
    "divider": "#EEF0EE",
    "fieldBorder": "#D5DAD6",
    "ink": "#1C1F1E",
    "ink2": "#3F4643",
    "muted": "#5B625F",
    "onAccent": "#FFFFFF",
    "toastBg": "#1C1F1E",
    "toastFg": "#FFFFFF",
    "toastAction": "#7FD4C3",
    "scrim": "rgba(20, 24, 22, 0.45)",
    "inventory": "#0F6B5C",
    "inventoryStrong": "#0A4F44",
    "inventoryTint": "#E3F1EE",
    "ledger": "#8A5A00",
    "ledgerStrong": "#6B4600",
    "ledgerTint": "#FBF0DC",
    "ledgerHero": "#3D2E12",
    "ledgerOnHero": "#FFFFFF",
    "ledgerHeroMuted": "#E8D3A6",
    "ledgerBg": "#F7F5F0",
    "ledgerBorder": "#E6E1D6",
    "plans": "#A3264E",
    "plansStrong": "#7E1C3C",
    "plansTint": "#FBE7EE",
    "plansHero": "#4A1426",
    "plansBg": "#F8F5F6",
    "plansBorder": "#EDE3E6",
    "plansHoliday": "#C0261B",
    "plansHolidayTint": "#FDEEEC",
    "vehicle": "#2F4A66",
    "vehicleTint": "#E4EBF2",
    "vehicleHero": "#1F344A",
    "vehicleOnHero": "#FFFFFF",
    "vehicleBg": "#F4F6F8",
    "vehicleBorder": "#E1E6EB",
    "life": "#0E7490",
    "lifeTint": "#E0F2F6",
    "lifeHero": "#0B4F63",
    "onLifeHero": "#FFFFFF",
    "lifeHeroRain": "#1D5FA8",
    "lifeBg": "#F3F7F8",
    "lifeBorder": "#DDE7EA",
    "danger": "#B42318",
    "dangerTint": "#FDECEA",
    "dangerBorder": "#F3C7C3",
    "warning": "#B4410F",
    "warningTint": "#FDEEE6",
    "caution": "#C98A12",
    "cautionTint": "#FBF3DF",
    "cautionStrong": "#7A5200",
    "info": "#1D5FA8",
    "infoTint": "#E7F0FB",
    "memberAll": "#8A5A00",
    "member1": "#0F6B5C",
    "member2": "#A3264E",
    "member3": "#1D5FA8"
  },
  "dark": {
    "bg": "#121514",
    "surface": "#1B1F1E",
    "surfaceSubtle": "#232826",
    "segment": "#2A302D",
    "border": "#2F3633",
    "divider": "#262C2A",
    "fieldBorder": "#47504C",
    "ink": "#EEF1EF",
    "ink2": "#C9CFCB",
    "muted": "#9AA39F",
    "onAccent": "#0B1210",
    "toastBg": "#EEF1EF",
    "toastFg": "#121514",
    "toastAction": "#0F6B5C",
    "scrim": "rgba(0, 0, 0, 0.6)",
    "inventory": "#4DB6A3",
    "inventoryStrong": "#7FD4C3",
    "inventoryTint": "#16332D",
    "ledger": "#E0A43A",
    "ledgerStrong": "#F2C66D",
    "ledgerTint": "#3A2C10",
    "ledgerHero": "#2A2112",
    "ledgerOnHero": "#F5EEDD",
    "ledgerHeroMuted": "#C9B48A",
    "ledgerBg": "#14120E",
    "ledgerBorder": "#332C20",
    "plans": "#E36D93",
    "plansStrong": "#F4A7BF",
    "plansTint": "#3A1823",
    "plansHero": "#2A0F18",
    "plansBg": "#151113",
    "plansBorder": "#33262B",
    "plansHoliday": "#FF8F80",
    "plansHolidayTint": "#2E1715",
    "vehicle": "#7FA6D1",
    "vehicleTint": "#1A2633",
    "vehicleHero": "#15202C",
    "vehicleOnHero": "#E8EEF5",
    "vehicleBg": "#111417",
    "vehicleBorder": "#28303A",
    "life": "#5CC8E0",
    "lifeTint": "#12303A",
    "lifeHero": "#12394A",
    "onLifeHero": "#E6F4F7",
    "lifeHeroRain": "#1F5C80",
    "lifeBg": "#101516",
    "lifeBorder": "#263236",
    "danger": "#F07868",
    "dangerTint": "#3A1715",
    "dangerBorder": "#5C2620",
    "warning": "#F08A5D",
    "warningTint": "#3A1E10",
    "caution": "#E0B04A",
    "cautionTint": "#3A2E10",
    "cautionStrong": "#F2CF7E",
    "info": "#7FB0EC",
    "infoTint": "#142538",
    "memberAll": "#E0A43A",
    "member1": "#4DB6A3",
    "member2": "#E36D93",
    "member3": "#7FB0EC"
  }
} as const;

export type ColorScheme = keyof typeof colors;
export type ColorToken = keyof (typeof colors)['light'];

export const fontFamily = { sans: undefined as string | undefined, mono: 'monospace' };

export const type = {
  "display": {
    "fontSize": 32,
    "lineHeight": 40,
    "fontWeight": "700"
  },
  "title": {
    "fontSize": 24,
    "lineHeight": 32,
    "fontWeight": "700"
  },
  "sheetTitle": {
    "fontSize": 17,
    "lineHeight": 24,
    "fontWeight": "700"
  },
  "bodyStrong": {
    "fontSize": 15,
    "lineHeight": 22,
    "fontWeight": "500"
  },
  "body": {
    "fontSize": 15,
    "lineHeight": 22,
    "fontWeight": "400"
  },
  "control": {
    "fontSize": 14,
    "lineHeight": 20,
    "fontWeight": "500"
  },
  "label": {
    "fontSize": 13,
    "lineHeight": 18,
    "fontWeight": "500"
  },
  "caption": {
    "fontSize": 12,
    "lineHeight": 18,
    "fontWeight": "400"
  },
  "micro": {
    "fontSize": 11,
    "lineHeight": 14,
    "fontWeight": "500"
  },
  "code": {
    "fontSize": 24,
    "lineHeight": 30,
    "fontWeight": "700",
    "fontFamily": "monospace"
  }
} as const;

export const space = {
  "1": 4,
  "2": 8,
  "3": 12,
  "4": 16,
  "5": 20,
  "6": 24
} as const;

export const radius = {
  "sm": 8,
  "md": 12,
  "lg": 14,
  "xl": 16,
  "2xl": 20,
  "pill": 999
} as const;

export const size = {
  "touch": 44,
  "row": 60,
  "button": 52,
  "fab": 56,
  "nav": 76,
  "swipe": 144
} as const;

export const shadows = {
  "light": {
    "fab": {
      "shadowColor": "rgb(15, 107, 92)",
      "shadowOffset": {
        "width": 0,
        "height": 6
      },
      "shadowOpacity": 0.3,
      "shadowRadius": 8,
      "elevation": 8
    },
    "float": {
      "shadowColor": "rgb(28, 31, 30)",
      "shadowOffset": {
        "width": 0,
        "height": 8
      },
      "shadowOpacity": 0.22,
      "shadowRadius": 10,
      "elevation": 10
    }
  },
  "dark": {
    "fab": {
      "shadowColor": "rgb(0, 0, 0)",
      "shadowOffset": {
        "width": 0,
        "height": 6
      },
      "shadowOpacity": 0.5,
      "shadowRadius": 8,
      "elevation": 8
    },
    "float": {
      "shadowColor": "rgb(0, 0, 0)",
      "shadowOffset": {
        "width": 0,
        "height": 8
      },
      "shadowOpacity": 0.55,
      "shadowRadius": 10,
      "elevation": 10
    }
  }
} as const;

/** 電子寵物插圖用色（不隨主題變化；只給 petArt 與寵物舞台） */
export const petColors = {
  "palettes": [
    [
      "#86d6bd",
      "#5bb89d",
      "#d8f5ec",
      "#f7c1c9"
    ],
    [
      "#ecc8a2",
      "#d2a275",
      "#fbeedf",
      "#f4b3a6"
    ],
    [
      "#f7b6c2",
      "#e48a9c",
      "#fde3e8",
      "#f08aa0"
    ],
    [
      "#a3cdf2",
      "#73ade0",
      "#e2f0fc",
      "#f4b8c8"
    ],
    [
      "#cfd3d8",
      "#a6adb5",
      "#f0f2f4",
      "#f2b7c2"
    ],
    [
      "#f5df7f",
      "#ddc152",
      "#fdf6d6",
      "#f4b39a"
    ],
    [
      "#c3b1ec",
      "#9d86d8",
      "#eee8fb",
      "#f5b8d0"
    ],
    [
      "#4d4d56",
      "#303038",
      "#80808c",
      "#d9a0a8"
    ],
    [
      "#5a97dc",
      "#336fbd",
      "#b4d3f5",
      "#f4b8c8"
    ],
    [
      "#b88a60",
      "#93673f",
      "#e3c9ab",
      "#f0b0a0"
    ]
  ],
  "art": {
    "ink": "#2b2a2a",
    "stage": "#cfe9f7",
    "white": "#ffffff",
    "pet1": "#aab8e0",
    "pet2": "#c9d4f0",
    "pet3": "#ffe3a3",
    "pet4": "#6e4a2a",
    "pet5": "#ff9ab0",
    "pet6": "#f3efe2",
    "pet7": "#7d5d3f",
    "pet8": "#ff8a9a",
    "pet9": "#ff5a77",
    "pet10": "#ffcf3a",
    "pet11": "#fff6b0",
    "pet12": "#7cc4f2",
    "pet13": "#4a9fd8",
    "pet14": "#8a2f3e",
    "pet15": "#ff8fa3",
    "pet16": "#f2a33a",
    "pet17": "#4c9a4a",
    "pet18": "#6cc46a",
    "pet19": "#7fd47c",
    "pet20": "#e2475a",
    "pet21": "#a82a3c",
    "pet22": "#c23246",
    "pet23": "#f7c948",
    "pet24": "#c99a1c",
    "pet25": "#f3c2cf",
    "pet26": "#c9a27c",
    "season1": "#9ad97a",
    "season2": "#7cc263",
    "season3": "#b6e29a",
    "season4": "#8fcf78",
    "season5": "#f7b6cc",
    "season6": "#f396b4",
    "season7": "#7fcc5a",
    "season8": "#5fb043",
    "season9": "#93d673",
    "season10": "#6cbf58",
    "season11": "#4fa64c",
    "season12": "#3d8f3a",
    "season13": "#c9b25e",
    "season14": "#ae943f",
    "season15": "#e0a75c",
    "season16": "#c98a45",
    "season17": "#f08a3c",
    "season18": "#d9622b",
    "season19": "#eef4f7",
    "season20": "#d5e2ea",
    "season21": "#f2f7fa",
    "season22": "#dae6ee",
    "season23": "#e7eef3",
    "scene1": "#7cc8f5",
    "scene2": "#d8f1ff",
    "scene3": "#ee8466",
    "scene4": "#ffd391",
    "scene5": "#121a42",
    "scene6": "#33427a",
    "scene7": "#8c9bab",
    "scene8": "#c7d0d8",
    "scene9": "#a9bfd0",
    "scene10": "#e3ecf2",
    "scene11": "#ffe69a",
    "scene12": "#f4f1d0",
    "scene13": "#fff3a8",
    "scene14": "#ffb36b",
    "scene15": "#9fb4c8",
    "scene16": "#8d6f7a",
    "scene17": "#232c52",
    "scene18": "#ffd97a",
    "scene19": "#8a5a3c",
    "scene20": "#efe3cf",
    "scene21": "#e7c8ad",
    "scene22": "#4f4a66",
    "scene23": "#e58f7a",
    "scene24": "#a8745a",
    "scene25": "#d9a066",
    "scene26": "#c08550",
    "scene27": "#9fc4de",
    "scene28": "#c98bb9",
    "scene29": "#f3d5ea",
    "scene30": "#d9d2c4",
    "scene31": "#0b1030",
    "scene32": "#ff8a50",
    "scene33": "#333344",
    "props1": "#4a5560",
    "props2": "#e6e9ec",
    "props3": "#ffd34d",
    "props4": "#b59cf0",
    "props5": "#f7a823",
    "props6": "#c96f5a",
    "props7": "#f2c9a0",
    "props8": "#e4b386",
    "props9": "#8a5a44",
    "props10": "#7da7d9",
    "props11": "#b5713d",
    "props12": "#c98345",
    "props13": "#e6a76a",
    "props14": "#4a90c2",
    "props15": "#6fb0de",
    "props16": "#d8784f",
    "props17": "#b85f3a",
    "ball1": "#d6e64a",
    "ball2": "#a9b82a",
    "ball3": "#333333",
    "ball4": "#f39bb5",
    "ball5": "#d46d8e",
    "ball6": "#cccccc",
    "ball7": "#c9c9c9",
    "ball8": "#9a4f1c",
    "ball9": "#5a2f12",
    "food1": "#24332b",
    "food2": "#f29a52",
    "food3": "#c8723a",
    "food4": "#b5303f",
    "food5": "#7a4a2a",
    "food6": "#b07a42",
    "food7": "#5a3a24",
    "food8": "#a9c3d6",
    "food9": "#7fb6e0",
    "black": "#000000",
    "hand1": "#f6d2b8",
    "hand2": "#c9937a",
    "hand3": "#d9a27a",
    "hand4": "#a9714c",
    "hand5": "#8d5a3b",
    "hand6": "#5e3a24",
    "hand7": "#d9a820",
    "hand8": "#e8b828",
    "fx1": "#5b4636",
    "fx2": "#ff6b81",
    "fx3": "#e8a920",
    "fx4": "#e6f6ff",
    "fx5": "#8fd0f5",
    "fx6": "#5a4fcf",
    "fx7": "#a08566",
    "fx8": "#e0b35c",
    "stage1": "#7d8a99",
    "stage2": "#4a5684",
    "stage3": "#cfe2f3",
    "stage4": "#f9c3d4",
    "stage5": "#e0b33c",
    "stage6": "#3a3a3a",
    "stage7": "#fff59a",
    "stage8": "#fffbd0"
  }
} as const;
