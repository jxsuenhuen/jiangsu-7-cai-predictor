from pathlib import Path
import shutil
root=Path(__file__).resolve().parent
dist=root/'dist'
if dist.exists(): shutil.rmtree(dist)
dist.mkdir()
for name in ['index.html','app.js','styles.css','service-worker.js','manifest.webmanifest','icon-192.png','icon-512.png','history.csv','data-status.json']:
    shutil.copy2(root/name,dist/name)
# V11 is an isolated sub-app; keep V10 root deployment intact.
v11=dist/'v11'
v11.mkdir()
for name in ['index.html','app.js','styles.css','sw.js','manifest.webmanifest']:
    shutil.copy2(root/'v11'/name,v11/name)
