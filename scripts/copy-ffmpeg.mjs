import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

const candidates = [
  path.join(projectRoot, 'node_modules', '@ffmpeg', 'core', 'dist', 'esm'),
  path.join(projectRoot, 'node_modules', '@ffmpeg', 'core', 'dist', 'umd'),
];

const targetDir = path.join(projectRoot, 'public', 'ffmpeg');
const filesToCopy = ['ffmpeg-core.js', 'ffmpeg-core.wasm'];

const sourceDir = candidates.find((dir) =>
  fs.existsSync(path.join(dir, 'ffmpeg-core.wasm'))
);

if (!sourceDir) {
  console.warn(
    '[copy-ffmpeg] 找不到 @ffmpeg/core/dist 檔案，請確認已正確安裝 @ffmpeg/core。'
  );
  process.exit(0);
}

fs.mkdirSync(targetDir, { recursive: true });

for (const fileName of filesToCopy) {
  const src = path.join(sourceDir, fileName);
  const dst = path.join(targetDir, fileName);
  if (!fs.existsSync(src)) {
    console.warn(`[copy-ffmpeg] 略過不存在的檔案：${src}`);
    continue;
  }
  fs.copyFileSync(src, dst);
}

const optionalWorker = path.join(sourceDir, 'ffmpeg-core.worker.js');
if (fs.existsSync(optionalWorker)) {
  fs.copyFileSync(optionalWorker, path.join(targetDir, 'ffmpeg-core.worker.js'));
}

console.log(`[copy-ffmpeg] 已複製 FFmpeg 核心檔案至 ${targetDir}`);
