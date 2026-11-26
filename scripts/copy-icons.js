// tsc compiles the TypeScript; the icons travel beside the nodes as they are.
const fs = require('fs');
const path = require('path');

for (const dir of ['nodes/Registra', 'nodes/RegistraTrigger']) {
  fs.mkdirSync(path.join('dist', dir), { recursive: true });
  fs.copyFileSync('icons/registra.svg', path.join('dist', dir, 'registra.svg'));
}
