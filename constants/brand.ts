import type { ImageSourcePropType } from "react-native";

export const BRAND = {
  name: "ELVANOQ",
  tagline: "Sua mídia. Sua experiência.",
  taglineInternational: "Your media. Your experience.",
  colors: {
    background: "#080B11",
    surface: "#10151F",
    surfaceAlt: "#161C27",
    deepBlue: "#0A2A66",
    primary: "#2F7BFF",
    accent: "#7FB2FF",
    textPrimary: "#EEF2F8",
    textSecondary: "#8C97A8",
    border: "rgba(238,242,248,0.10)",
    success: "#5EE0A8",
    warning: "#E8B44C",
    error: "#FF5A5F",
  },
} as const;

export const BrandAssets: Record<"icon" | "foreground" | "background" | "logo" | "wordmark" | "loginWordmark" | "symbol" | "splash", ImageSourcePropType> = {
  icon: require("@/assets/images/brand/ELVANOQ_app_icon_v4.png"),
  foreground: require("@/assets/images/brand/ELVANOQ_adaptive_foreground_v2.png"),
  background: require("@/assets/images/brand/ELVANOQ_adaptive_background_v2.png"),
  logo: require("@/assets/images/brand/ELVANOQ_logo_transparent.png"),
  wordmark: require("@/assets/images/brand/ELVANOQ_wordmark_white_transparent.png"),
  loginWordmark: require("@/assets/images/brand/ELVANOQ_login_wordmark_v2.png"),
  symbol: require("@/assets/images/brand/ELVANOQ_adaptive_foreground_v2.png"),
  splash: require("@/assets/images/brand/ELVANOQ_splash_mobile_v2.png"),
};

