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
