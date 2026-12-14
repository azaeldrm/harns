/**
 * The palettes of the Omarchy themes harns has a baked logo for, as Omarchy writes them for Herdr: the colours harns
 * reads, in the order of KEYS.
 */
const KEYS = ['background', 'foreground', 'accent', 'selection', 'ansi1', 'ansi2', 'ansi3', 'ansi4', 'ansi5', 'ansi6', 'ansi9', 'ansi11'];

const PALETTES = {
  'asclepius': '#25221e #d6c7b0 #b8a06a #423d36 #b5655a #8a9a6a #cdb273 #7d8fa0 #a07a8a #7a9a8e #cc7a6e #dcc386',
  'harns-monochrome': '#080a0b #dededb #c4c8ca #303337 #d88179 #6cc48a #aeb2b3 #989ea3 #aaaeb2 #b8bec0 #e39a92 #dadcda',
  'hello-kitty': '#fff0f5 #452439 #a2255b #efbfd0 #ae254b #3d6c51 #805910 #4c56a0 #8f427a #266d71 #c62c5b #956117',
  'hollowfall': '#101112 #eeeae1 #ed2928 #522422 #ed2928 #2b785f #dcb657 #829fbc #ae80a1 #33ad95 #ff544b #f5d27b',
  'anduril-bluechip': '#0a0b0c #d6d4cd #3d7bff #12254d #d8414f #8fa67a #ba9f80 #3d7bff #8f8fc4 #3fa9d6 #f05d6b #dff140',
  'catppuccin': '#1e1e2e #cdd6f4 #89b4fa #45475a #f38ba8 #a6e3a1 #f9e2af #89b4fa #f5c2e7 #94e2d5 #f38ba8 #f9e2af',
  'catppuccin-latte': '#eff1f5 #4c4f69 #1e66f5 #ccd0da #d20f39 #40a02b #df8e1d #1e66f5 #ea76cb #179299 #d20f39 #df8e1d',
  'ethereal': '#060b1e #ffcead #7d82d9 #252e56 #ed5b5a #92a593 #e9bb4f #7d82d9 #c89dc1 #a3bfd1 #faaaa9 #f7dc9c',
  'everforest': '#2d353b #d3c6aa #7fbbb3 #3d484d #e67e80 #a7c080 #dbbc7f #7fbbb3 #d699b6 #83c092 #e67e80 #dbbc7f',
  'flexoki-light': '#fffcf0 #100f0f #205ea6 #cecdc3 #d14d41 #879a39 #d0a215 #205ea6 #ce5d97 #3aa99f #d14d41 #d0a215',
  'gruvbox': '#282828 #d4be98 #7daea3 #504945 #ea6962 #a9b665 #d8a657 #7daea3 #d3869b #89b482 #ea6962 #d8a657',
  'hackerman': '#0b0c16 #ddf7ff #82fb9c #1f253a #50f872 #4fe88f #50f7d4 #829dd4 #86a7df #7cf8f7 #85ff9d #a4ffec',
  'jade-horse': '#142620 #dfede5 #8bcbb1 #2b5147 #d88d91 #8bcbb1 #c5cc91 #96b7d0 #b7a1c8 #86c7c5 #e6a6aa #dce1ac',
  'kanagawa': '#1f1f28 #dcd7ba #dcd7ba #363646 #c34043 #76946a #c0a36e #7e9cd8 #957fb8 #6a9589 #e82424 #e6c384',
  'last-horizon': '#0c0b0c #fafcfb #b59790 #584e51 #c38b7b #87a9b0 #6b5e73 #b59790 #c4d8e2 #a5a0b6 #c38b7b #6b5e73',
  'lumon': '#16242d #d6e2ee #8bc9eb #243d56 #4d86b0 #5e95bc #6fa4c9 #6fb8e3 #8bc9eb #b4e4f6 #73a6cb #9dcae5',
  'lupine': '#fafafa #212121 #3264eb #d0d0d0 #c900c4 #4a2fd0 #026fde #3264eb #8a4ad7 #0c67de #f930fb #358fff',
  'matte-black': '#121212 #bebebe #e68e0d #2a2a2a #d35f5f #ffc107 #b91c1c #e68e0d #d35f5f #bebebe #b91c1c #b90a0a',
  'miasma': '#222222 #c2c2b0 #78824b #383838 #685742 #5f875f #b36d43 #78824b #bb7744 #c9a554 #685742 #b36d43',
  'nord': '#2e3440 #d8dee9 #81a1c1 #434c5e #bf616a #a3be8c #ebcb8b #81a1c1 #b48ead #88c0d0 #bf616a #ebcb8b',
  'retro-82': '#05182e #f6dcac #faa968 #134e5a #f85525 #028391 #e97b3c #3f8f8a #3f8f8a #8cbfb8 #f85525 #e97b3c',
  'ristretto': '#2c2525 #e6d9db #f38d70 #403e41 #fd6883 #adda78 #f9cc6c #f38d70 #a8a9eb #85dacc #ff8297 #fcd675',
  'rose-pine': '#faf4ed #575279 #56949f #dfdad9 #b4637a #286983 #ea9d34 #56949f #907aa9 #d7827e #b4637a #ea9d34',
  'solitude': '#101315 #cacccc #798186 #343d41 #565d60 #9fa5a9 #d9dbdc #798186 #aeaeae #707070 #de6145 #c9c2b4',
  'starship': '#1c1c1e #f5f5f7 #ff9f0a #3a3a3c #ff5f4a #ff9f0a #ffc27a #8fb8de #ff8fa3 #a6dcef #ff8373 #ffd8a8',
  'tokyo-night': '#1a1b26 #a9b1d6 #7aa2f7 #292e42 #f7768e #9ece6a #e0af68 #7aa2f7 #ad8ee6 #449dab #ff7a93 #ff9e64',
  'vantablack': '#000000 #ffffff #8d8d8d #1a1a1a #a4a4a4 #b6b6b6 #cecece #8d8d8d #9b9b9b #b0b0b0 #a4a4a4 #cecece',
  'white': '#ffffff #000000 #6e6e6e #c0c0c0 #2a2a2a #3a3a3a #4a4a4a #1a1a1a #2e2e2e #3e3e3e #2a2a2a #4a4a4a',
};

export const OMARCHY_PALETTES = Object.fromEntries(Object.entries(PALETTES).map(([name, colors]) => {
  const values = colors.split(' ');
  return [name, Object.fromEntries(KEYS.map((key, i) => [key, values[i]]))];
}));
