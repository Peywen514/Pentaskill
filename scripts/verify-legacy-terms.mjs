// Compare the captured legacy HTML with the current terms, allowing the two requested changes only.
import {readFile} from 'node:fs/promises';
import {purchaseTerms} from '../src/purchase-terms.js';
const html=await readFile(process.argv[2],'utf8');
const start=html.indexOf('<div class="modal-body terms-modal-content"');
const end=html.indexOf('<button type="button" class="btn btn-primary btn-block" onclick="acceptTermsAndClose()"',start);
if(start<0||end<0)throw Error('舊站條款區段不存在');
let text=html.slice(start,end).replace(/<!--[^]*?-->/g,'').replace(/<\/?(?:div|p|h4|li|br)\b[^>]*>/gi,'\n').replace(/<[^>]+>/g,'').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').split('\n').map(line=>line.trim()).filter(Boolean).join('\n');
const oldPlatform='一對一個教課程原則上全面使用精五門平台內建線上教室進行；若遇系統例行維護或突發連線異常，經本公司通知後，得以備選之第三方線上工具（如 Zoom 或 Google Meet 等）進行替代授課。';
if(!text.includes(oldPlatform))throw Error('找不到原平台條款');
text=text.replace(oldPlatform,'一對一個教課程使用 Zoom、Google Meet 或其他適當的線上會議平台進行，實際使用的平台以課程通知為準。');
const from=text.indexOf('為維持學習連貫性，個教學員所購堂數自'),to=text.indexOf('第九條、一對一個教退費標準',from);
if(from<0||to<0)throw Error('找不到原效期條款');
text=text.slice(0,from)+'為維持有效學習品質，個教學員所購堂數應自付款完成日起六個月內使用完畢；逾期未使用之堂數失效。\n'+text.slice(to);
if(text!==purchaseTerms){let i=0;while(i<text.length&&text[i]===purchaseTerms[i])i++;throw Error(`其他條款文字不一致：位置 ${i}`)}
console.log('文字比對通過：除上課平台及個教效期兩處指定變更，條款文字與擷取的舊站內容一致；原 HTML 視覺格式未保留。');
