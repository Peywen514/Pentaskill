import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {inputHash} from '../server/admin-video-bundle.mjs';

test('後台上傳程式的瀏覽器套件與來源一致',async()=>{
  const hash=createHash('sha256');
  for(const path of ['../src/admin-video.js','../src/tus-upload.js','../package-lock.json'])hash.update((await readFile(new URL(path,import.meta.url),'utf8')).replaceAll('\r\n','\n'));
  assert.equal(inputHash,hash.digest('hex'),'請執行 npm run build:admin-video');
});
