/**
 * SVG / Recharts 无法直接消费 Tailwind token 的取色出口。
 * 数值必须与 styles/tokens.css 保持同步（唯一色彩事实源）。
 */
export const palette = {
  primary: '#B9A7E6',
  primaryBright: '#D8CDF4',
  accent: '#F5B8CB',
  info: '#9CC8F5',
  success: '#7BD8A5',
  warning: '#EFC271',
  danger: '#F07B8E',
  fgTertiary: '#6F6A7D',
  bgBase: '#16151B',
} as const