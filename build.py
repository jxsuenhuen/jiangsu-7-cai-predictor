from pathlib import Path
import shutil
root=Path(__file__).resolve().parent
dist=root/'dist'
if dist.exists(): shutil.rmtree(dist)
dist.mkdir()
for name in ['index.html','four-algorithm.html','app.js','styles.css','service-worker.js','manifest.webmanifest','icon-zhong.svg','apple-touch-icon.png','icon-zhong-192.png','icon-zhong-512.png','icon-192.png','icon-512.png','history.csv','data-status.json','prediction-ledger.json']:
    shutil.copy2(root/name,dist/name)
for name in ['js7-auth.js', 'js7-records.js', 'js7-sync.js', 'js7-sync.css']:
    shutil.copy2(root/name,dist/name)
# Keep legacy and development versions available; publish the final app separately.
for version in ['v11','v12','final']:
    target=dist/version
    target.mkdir()
    for name in ['index.html','app.js','styles.css','sw.js','manifest.webmanifest']:
        shutil.copy2(root/version/name,target/name)

# The experiment is a static, independently scoped PWA. It never trains in the
# production build and only its public assets are packaged.
if (root / 'ai-lab' / 'index.html').is_file():
    shutil.copytree(root / 'ai-lab', dist / 'ai-lab',
                    ignore=shutil.ignore_patterns('*.new', '.*', '__pycache__'))
