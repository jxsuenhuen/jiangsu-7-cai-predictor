from pathlib import Path
import shutil
root=Path(__file__).resolve().parent
dist=root/'dist'
if dist.exists(): shutil.rmtree(dist)
dist.mkdir()
for name in ['index.html','app.js','styles.css','service-worker.js','manifest.webmanifest','icon-192.png','icon-512.png','history.csv','data-status.json','prediction-ledger.json']:
    shutil.copy2(root/name,dist/name)
# Keep legacy and development versions available; publish the final app separately.
for version in ['v11','v12','final']:
    target=dist/version
    target.mkdir()
    for name in ['index.html','app.js','styles.css','sw.js','manifest.webmanifest']:
        shutil.copy2(root/version/name,target/name)
