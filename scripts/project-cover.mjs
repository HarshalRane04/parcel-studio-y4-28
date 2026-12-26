// The portfolio card uses the same drawing as the viewer, including the
// actual dimensions. PNG is committed so everyday builds need no SVG tool.
export function coverDrawing(shell) {
  const plate=shell.replace('width="1520" height="1160"','x="665" y="30" width="945" height="840"')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900">
  <title>Parcel Studio · A Bangkok land study by Harshal Rane</title>
  <defs>
    <pattern id="grid" width="36" height="36" patternUnits="userSpaceOnUse">
      <path d="M0 36V0H36" fill="none" stroke="#c4cfbc" stroke-width="1"/>
    </pattern>
  </defs>
  <rect width="1600" height="900" fill="#eef1e6"/>
  <rect width="1600" height="900" fill="url(#grid)" opacity=".68"/>
  <path d="M0 0H666V900H0Z" fill="#153c34"/>
  <g id="brand" transform="translate(79 96) scale(1.5)" stroke-linejoin="round">
    <path d="m2 20 15 8.4L32 20v4L17 32 2 24Z" fill="#89bca0"/>
    <path d="M2 10 17 2l15 8-15 8.4Z" fill="#e8edcd"/>
    <path d="M2 10v7.5L15 25v-7.8Z" fill="#fffdf5"/>
    <path d="M19 18 32 10.5V18l-13 7Z" fill="#dca265"/>
    <path d="M2 10 17 18.35 32 10M17 18.4v8.4M9.6 6l14.9 8" stroke="#153c34" fill="none" stroke-width="1.6"/>
  </g>
  <g fill="#fffef5" font-family="Helvetica Neue,Arial,sans-serif">
    <text x="144" y="136" font-size="41" font-weight="bold" letter-spacing="-1.9">Parcel Studio</text>
    <text x="83" y="326" font-family="Menlo,monospace" font-size="23" letter-spacing="2.6" fill="#b1cbb8">BANGKOK  /  Y.4-28</text>
    <text x="77" y="438" font-size="84" font-weight="bold" letter-spacing="-4">What fits on</text>
    <text x="77" y="532" font-size="84" font-weight="bold" letter-spacing="-4">a <tspan fill="#efba7a">365 m²</tspan> plot?</text>
    <path d="M82 724H584" stroke="#81a291" stroke-width="1"/>
    <text x="83" y="790" font-size="29" font-weight="500" letter-spacing="-.5">Harshal Rane</text>
  </g>
  <g id="drawing">${plate}</g>
</svg>`
}
