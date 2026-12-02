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

// Só as variantes que o BrandLogo usa: cada require aqui entra no APK.
export const BrandAssets: Record<"logo" | "wordmark" | "loginWordmark" | "symbol", ImageSourcePropType> = {
  logo: require("@/assets/images/brand/ELVANOQ_logo_transparent.png"),
  wordmark: require("@/assets/images/brand/ELVANOQ_wordmark_white_transparent.png"),
  loginWordmark: require("@/assets/images/brand/ELVANOQ_login_wordmark_v2.png"),
  symbol: require("@/assets/images/brand/ELVANOQ_adaptive_foreground_v2.png"),
};

