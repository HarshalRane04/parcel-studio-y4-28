import { withNavigation } from './scripts/studio-navigation.mjs';
import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig({
  base: './',
  plugins: [
    { name: 'studio-navigation', transformIndexHtml: { order: 'pre', handler: html => withNavigation(html, 'workspace') } },
    viteSingleFile(),
    // With file:// each document may have its own opaque origin. Browsers can
    // ignore download on links to sibling files. Package the same bytes in a
    // local-only script so those links can use document-owned Blob URLs.
    {
      name:'portable-project-downloads',
      apply:'build',
      generateBundle(){
        const files=['entrance.project.json','shortlist.project.json','gates.project.json','brief.pdf'];
        const payload=Object.fromEntries(files.map(name=>[
          './project/'+name,readFileSync(new URL('./public/project/'+name,import.meta.url)).toString('base64')
        ]));
        const source=`(() => {
          const files=${JSON.stringify(payload)}
          const urls=new Map()
          for (const link of document.querySelectorAll('a[download]')) {
            const path=link.getAttribute('href')
            if (!Object.hasOwn(files,path)) continue
            if (!urls.has(path)) {
              const type=path.endsWith('.pdf')?'application/pdf':'application/json'
              const bytes=Uint8Array.from(atob(files[path]),c=>c.charCodeAt(0))
              urls.set(path,URL.createObjectURL(new Blob([bytes],{type})))
            }
            link.href=urls.get(path)
          }
        })()`;
        this.emitFile({type:'asset',fileName:'project/portable.js',source});
      }
    },
  ],
  build: { target: 'es2022', reportCompressedSize: false },
});
