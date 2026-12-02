import type { Module } from './model'

/* Shared design tokens for SVG attributes and 3D stick-figure depth shading.
   Keep in sync with :root custom properties in src/styles.css and DESIGN.md. */
export const ringTones: Record<Module, string> = {
  workout: 'var(--tone-workout)',
  mobility: 'var(--tone-mobility)',
  rehab: 'var(--tone-rehab)',
  foam: 'var(--tone-foam)',
}

export const chartTokens = {
  series: 'var(--blue-soft)',
  grid: 'var(--chart-grid)',
  crosshair: 'var(--muted)',
  dotStroke: 'var(--surface)',
} as const

export const playerRingTones = {
  work: 'var(--go-hover)',
  ready: 'var(--text)',
  rest: 'var(--blue-soft)',
  switch: 'var(--blue-soft)',
} as const

/* RGB endpoint pairs and material strokes for 3D depth-interpolated stick-figure rendering. */
export const rigTokens = {
  bodyShade: [[126, 147, 183], [241, 245, 252]] as const,
  guardShade: [[60, 86, 109], [111, 144, 171]] as const,
  band: 'var(--rig-band)',
  db: 'var(--blue-soft)',
  dbStroke: 'var(--bg-2)',
  pillowFill: 'var(--rig-pillow)',
  pillowStroke: 'var(--stone)',
  foamBall: 'var(--rig-foam)',
  foamSeam: 'var(--rig-foam-seam)',
  tennisBall: 'var(--rig-tennis)',
  tennisSeam: 'var(--rig-tennis-seam)',
  floorLine: 'var(--rig-muted)',
  floorFill: 'var(--rig-floor)',
  floorStroke: 'var(--rig-floor-line)',
  matFill: 'var(--rig-mat)',
  matStroke: 'var(--rig-mat-line)',
  wallFill: 'var(--rig-box)',
  boxFill: 'var(--rig-box)',
  boxTopFill: 'var(--rig-box-top)',
  boxTopStroke: 'var(--rig-box-line)',
  tape: 'var(--rig-tape)',
  shadow: 'var(--rig-shadow)',
  closeUpFig: 'var(--rig-closeup-fig)',
  closeUpDim: 'var(--rig-pillow)',
  closeUpSkin2: 'var(--rig-closeup-skin)',
} as const
