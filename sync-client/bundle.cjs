const fs = require('node:fs');
const license = ['@supabase/auth-js/LICENSE','tslib/LICENSE.txt'].map(path =>
  fs.readFileSync('node_modules/' + path, 'utf8').replace(/\r\n/g,'\n').trim()).join('\n');
require('esbuild').buildSync({
  stdin: { contents: "import {AuthClient} from '@supabase/auth-js'; window.JS7AuthClient = AuthClient;", resolveDir: __dirname },
  banner: { js: '/*! @supabase/auth-js and tslib\n' + license + '\n*/' },
  bundle: true, minify: true, target: 'safari15', platform: 'browser',
  supported: {'template-literal':false},
  outfile: '../js7-auth.js'
});
