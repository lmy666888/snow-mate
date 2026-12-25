import type { Look } from "./types";
export interface Style {
  label: string;
  /** Sky from the top down to the horizon, and around the sun. */
  zenith: string;
  middle: string;
  horizon: string;
  glow: string;
  /** Direction to the sun or moon: degrees from north, degrees up. */
  sunAt: [number, number];
  sun: string;
  sunPower: number;
  /** Colour of the shadows: light from the sky and back from the snow. */
  shade: string;
  bounce: string;
  shadePower: number;
  snow: string;
  tree: string;
  rock: string;
  mist: number;
  left: string;
  right: string;
  spray: string;
  stars: number;
  cloud: string;
  /** Glowing piste lights. */
  neon: number;
}
export const STYLES: Record<Look, Style> = {
  sunset: {
    label: "日落",
    zenith: "#3D3A8C",
    middle: "#C65C9A",
    horizon: "#FF9E6B",
    glow: "#FFD98A",
    sunAt: [107, 11],
    sun: "#FFA262",
    sunPower: 9.5,
    shade: "#6A6CF0",
    bounce: "#9A5CB8",
    shadePower: 0.95,
    snow: "#F6EEF2",
    tree: "#3F7F92",
    rock: "#5A4A7A",
    mist: 0.00026,
    left: "#FF2E88",
    right: "#1B47C9",
    spray: "#FFE3D2",
    stars: 0.25,
    cloud: "#FFB08C",
    neon: 0,
  },
  dawn: {
    label: "清晨",
    zenith: "#1C6FA8",
    middle: "#58C6DC",
    horizon: "#FFDf9A",
    glow: "#FFF0B8",
    sunAt: [70, 16],
    sun: "#FFCB73",
    sunPower: 8.6,
    shade: "#4C9FE6",
    bounce: "#57B7BE",
    shadePower: 0.85,
    snow: "#F2F6FA",
    tree: "#23978A",
    rock: "#4B6B82",
    mist: 0.00022,
    left: "#F0507E",
    right: "#075E8C",
    spray: "#FFF4D6",
    stars: 0,
    cloud: "#FFE7B5",
    neon: 0,
  },
  night: {
    label: "夜滑",
    zenith: "#070B2E",
    middle: "#152A6B",
    horizon: "#4A3C9C",
    glow: "#A8C4FF",
    sunAt: [130, 24],
    sun: "#9DB8FF",
    sunPower: 2.6,
    shade: "#3C4CC8",
    bounce: "#4B2F9E",
    shadePower: 0.85,
    snow: "#E2E8FF",
    tree: "#1E4A86",
    rock: "#2E2F66",
    mist: 0.00024,
    left: "#FF4FC3",
    right: "#22E0F0",
    spray: "#CFE4FF",
    stars: 1,
    cloud: "#2B3F96",
    neon: 1,
  },
};
/** A direction on the map as x, y, z. */
export function toward([bearing, up]: [number, number]) {
  const b = (bearing * Math.PI) / 180,
    u = (up * Math.PI) / 180;
  return [
    Math.sin(b) * Math.cos(u),
    Math.sin(u),
    -Math.cos(b) * Math.cos(u),
  ] as const;
}
