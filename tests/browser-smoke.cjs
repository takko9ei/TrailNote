const { chromium, firefox, webkit } = require('playwright');
const engines = new Map(Object.entries({ chromium, firefox, webkit }));
const engine = (process.env.TRAIL_BROWSER ?? 'chromium').trim().toLowerCase();
if (!engines.has(engine)) throw new Error(`Unsupported TRAIL_BROWSER "${engine}". Choose chromium, firefox, or webkit.`);
const executablePath = process.env.TRAIL_BROWSER_PATH || (engine === 'chromium' ? process.env.CHROME_PATH : undefined);
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const { tmpdir } = require('node:os');
const origin='http://localhost:4173';
(async()=>{
 const viewport = { width: 1440, height: 940 };
 let browser, context, profile;
 try {
  if (engine === 'webkit') {
   // Container WebKit's ephemeral stores do not reliably persist IndexedDB Blobs.
   // Use a fresh, private disk profile, never an installed browser's profile.
   profile = fs.mkdtempSync(path.join(tmpdir(), 'trailnote-smoke-webkit-'));
   context = await webkit.launchPersistentContext(profile, { executablePath, viewport });
  } else {
   browser = await engines.get(engine).launch({
    executablePath,
    ...(engine === 'chromium' ? { args: ['--disable-background-networking'] } : {}),
   });
   context = await browser.newContext({ viewport });
  }
  const page = await context.newPage();
 const unloadPrompts=[];
 let stayOnReload=false;
 if (engine==='chromium') page.on('dialog',dialog=>{
  unloadPrompts.push(dialog.type());
  return stayOnReload ? dialog.dismiss() : dialog.accept();
 });
 const screenshots = process.env.TRAIL_SCREENSHOTS;
 if (screenshots) fs.mkdirSync(screenshots, { recursive: true });
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 const dist=path.resolve(__dirname, '../dist');
 await page.route(origin+'/**',async route=>{
  const url=new URL(route.request().url());
  const file=path.join(dist,url.pathname==='/'?'index.html':url.pathname);
  if (!fs.existsSync(file)) return route.abort();
  await route.fulfill({path:file});
 });
 await page.goto(origin);
 await page.getByRole('heading',{name:/Every journal starts/}).waitFor();
 assert.equal(await page.getByRole('article').count(),0);
 if (screenshots) await page.screenshot({path:path.join(screenshots,'trailnote-desktop.png')});
 await page.getByRole('button',{name:'Try sample entries'}).click();
 await page.getByRole('button',{name:'Common Kingfisher'}).waitFor();
 assert.equal(await page.getByRole('article').count(),3);
 const stats=await page.getByRole('region',{name:'Personal journal at a glance'}).innerText();
 assert.match(stats,/0\s+Observations\s+0\s+Species\s+0\s+Places/);
 await page.getByRole('button',{name:'Remove samples'}).click();
 await page.getByRole('heading',{name:/Every journal starts/}).waitFor();
 await page.getByRole('button',{name:'New observation'}).click();
 const species=page.getByRole('combobox',{name:'Species'});
 await page.setViewportSize({width:320,height:640});
 await species.fill('a');
 await page.getByRole('option').nth(5).waitFor({state:'attached'});
 const originalEditorScroll=await page.locator('.editor').evaluate(editor=>editor.scrollTop);
 const expectActiveVisible=async index=>{
  const state=await species.evaluate(input=>{
   const list=document.getElementById(input.getAttribute('aria-controls'));
   const id=input.getAttribute('aria-activedescendant');
   const active=document.getElementById(id);
   const option=active.getBoundingClientRect();
   const bounds=list.getBoundingClientRect();
   const top=bounds.top+list.clientTop;
   return {id,selected:active.getAttribute('aria-selected'),visible:option.top>=top-1&&option.bottom<=top+list.clientHeight+1,
    sameFocus:document.activeElement===input,editorScroll:input.closest('.editor').scrollTop};
  });
  assert.deepEqual(state,{id:`taxon-${index}`,selected:'true',visible:true,sameFocus:true,editorScroll:originalEditorScroll});
 };
 await species.press('ArrowUp');
 await expectActiveVisible(5);
 await species.press('ArrowDown');
 await expectActiveVisible(0);
 await species.press('Escape');
 assert.equal(await species.getAttribute('aria-expanded'),'false');
 await page.setViewportSize(viewport);
 for (const label of ['きびたき', '黄眉姬鹟', '黃眉姬鶲', 'Ficedula narcissina']) {
  await species.fill(label);
  await page.getByRole('option',{name:/Narcissus Flycatcher/}).waitFor();
 }
 await species.fill('カワセミ');
 await page.getByRole('option',{name:/Common Kingfisher/}).waitFor();
 await species.press('ArrowDown');
 await species.press('Enter');
 assert.equal(await species.inputValue(),'Common Kingfisher');
 await page.getByLabel('Place',{exact:true}).fill('Test River');
 await page.getByLabel('Field notes').fill('Blue flash near a willow.');
 if (engine==='chromium') {
  // Native prompts require a real interaction (the editor was opened by a click).
  stayOnReload=true;
  const [prompt]=await Promise.all([
   page.waitForEvent('dialog',{timeout:5000}),
   page.evaluate(()=>{ setTimeout(()=>location.reload(),0); }),
  ]);
  assert.equal(prompt.type(),'beforeunload');
  assert.equal(await species.inputValue(),'Common Kingfisher');
  assert.equal(await page.getByLabel('Field notes').inputValue(),'Blue flash near a willow.');
  stayOnReload=false;
 }
 await page.locator('input[type=file]').setInputFiles({name:'river.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOwzQsFAAHsAQEMctWhAAAAAElFTkSuQmCC','base64')});
 await page.getByRole('button',{name:'Save observation'}).click();
 await page.getByRole('button',{name:'Common Kingfisher'}).waitFor();
 await page.reload();
 await page.getByRole('button',{name:'Common Kingfisher'}).waitFor();
 if (engine==='chromium') assert.deepEqual(unloadPrompts,['beforeunload'],'saved forms must not prompt again');
 await page.locator('article img').waitFor();
 await page.getByRole('searchbox').fill('willow');
 assert.equal(await page.getByRole('article').count(),1);
 await page.getByRole('searchbox').fill('unknown taxonomy');
 await page.getByRole('heading',{name:'Nothing in this patch'}).waitFor();
 await page.getByRole('button',{name:'Clear search'}).click();
 await page.getByRole('button',{name:'Common Kingfisher'}).click();
 await page.getByLabel('Field notes').fill('Changed draft');
 await page.getByRole('button',{name:'Cancel'}).click();
 await page.getByText('Discard unsaved changes?').waitFor();
 await page.getByRole('button',{name:'Keep editing'}).click();
 await page.locator('summary').filter({hasText:'Coordinates'}).click();
 await page.getByLabel('Latitude').fill('35.68');
 await page.getByLabel('Longitude').fill('139.75');
 await page.getByRole('button',{name:'Save observation'}).click();
 await page.getByText('Changed draft').waitFor();
 await page.setViewportSize({width:390,height:844});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth),true);
 if (screenshots) await page.screenshot({path:path.join(screenshots,'trailnote-mobile.png'),fullPage:true});
 const nav=page.getByRole('navigation',{name:'Workspace'});
 await nav.getByRole('link',{name:'Map',exact:true}).click();
 await page.getByRole('heading',{name:'Places you noticed.'}).waitFor();
 await page.getByRole('button',{name:'Show Common Kingfisher at Test River'}).click();
 await page.getByRole('heading',{name:'Selected sightings'}).waitFor();
 await page.getByRole('complementary',{name:'Map sighting list'}).getByRole('button',{name:/Common Kingfisher/}).click();
 await page.getByRole('dialog',{name:'Edit observation'}).waitFor();
 assert.equal(await page.getByLabel('Latitude').inputValue(),'35.68');
 await page.getByRole('button',{name:'Close editor'}).click();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth),true);
 if (screenshots) await page.screenshot({path:path.join(screenshots,'trailnote-map-mobile.png'),fullPage:true});
 await nav.getByRole('link',{name:'Checklists',exact:true}).click();
 await page.getByRole('heading',{name:'Checklists',exact:true}).waitFor();
 await page.getByPlaceholder('e.g. Winter river birds').fill('Riverside field list');
 await page.getByRole('button',{name:'Create list'}).click();
 await page.getByRole('heading',{name:'Riverside field list'}).waitFor();
 await page.getByPlaceholder('Search species or enter a new name').fill('Common Kingfisher');
 await page.getByRole('button',{name:'Add species'}).click();
 await page.getByText('In your journal',{exact:true}).waitFor();
 const check=page.getByRole('checkbox',{name:'Common Kingfisher'});
 await check.check();
 await page.waitForFunction(()=>document.querySelector('progress')?.value===1);
 await page.waitForFunction(()=>!document.querySelector('.tn-list-tick input')?.disabled);
 await page.reload();
 await page.getByRole('heading',{name:'Checklists',exact:true}).waitFor();
 await page.getByRole('button',{name:/Riverside field list/}).click();
 assert.equal(await page.getByRole('checkbox',{name:'Common Kingfisher'}).isChecked(),true);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth),true);
 await nav.getByRole('link',{name:'Stats',exact:true}).click();
 await page.getByRole('heading',{name:'Patterns in your path.'}).waitFor();
 await page.getByRole('region',{name:'Top species'}).getByText('Common Kingfisher',{exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth),true);
 await nav.getByRole('link',{name:'Data',exact:true}).click();
 await page.getByRole('heading',{name:'Data & backups'}).waitFor();
 const [backup]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Download backup'}).click()]);
 const backupPath=await backup.path();
 assert.ok(backupPath);
 const csvInput=page.getByLabel('Open CSV');
 const backupInput=page.getByLabel('Open backup');
 const stage=async(input,file,heading)=>{
  await input.focus();
  await input.setInputFiles(file);
  const review=page.getByRole('region',{name:heading});
  await review.waitFor();
  assert.equal(await review.evaluate(element=>element===document.activeElement),true);
 };
 const finishReview=async(button,message,target)=>{
  await page.getByRole('button',{name:button}).press('Enter');
  await page.getByText(message).waitFor();
  assert.equal(await target.evaluate(element=>element===document.activeElement),true,`focus returns to file input after ${button}`);
 };
 const csvFile={name:'more-sightings.csv',mimeType:'text/csv',
  buffer:Buffer.from('species,observed_at,count,place,latitude,longitude,notes\nBarn Swallow,2026-07-01T06:00:00Z,3,Test River,35.70,139.70,CSV test\nBarn Swallow,2026-07-01T06:00:00Z,3,Test River,35.71,139.71,CSV test\nBad row,not a date,1,,,,\n')};
 await stage(csvInput,csvFile,'Review CSV import');
 await finishReview('Cancel preview','Import preview discarded. No records changed.',csvInput);
 await stage(csvInput,csvFile,'Review CSV import');
 await finishReview('Import 2 new rows',/Imported 2 new observations\. Skipped 0 duplicates and 1 invalid row/,csvInput);
 await nav.getByRole('link',{name:'Journal',exact:true}).click();
 await page.getByRole('button',{name:'Barn Swallow',exact:true}).first().waitFor();
 assert.equal(await page.getByRole('button',{name:'Barn Swallow',exact:true}).count(),2);
 await nav.getByRole('link',{name:'Data',exact:true}).click();
 const backupFile={name:'trailnote-smoke.json',mimeType:'application/json',buffer:fs.readFileSync(backupPath)};
 await stage(backupInput,backupFile,'Review backup restore');
 await finishReview('Cancel preview','Import preview discarded. No records changed.',backupInput);
 await stage(backupInput,backupFile,'Review backup restore');
 const restore=page.getByRole('button',{name:'Replace with this backup'});
 assert.equal(await restore.isEnabled(),false);
 await page.getByRole('checkbox',{name:/I understand that restore replaces/}).check();
 await finishReview('Replace with this backup',/Restored 1 observation and 1 checklist/,backupInput);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth),true);
 await nav.getByRole('link',{name:'Journal',exact:true}).click();
 await page.getByRole('button',{name:'Common Kingfisher'}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Barn Swallow',exact:true}).count(),0);
 await page.getByRole('button',{name:'Common Kingfisher'}).click();
 await page.locator('.photo-tray img').waitFor();
 await page.waitForFunction(()=>document.querySelector('.photo-tray img')?.naturalWidth>0);
 await page.getByRole('button',{name:'Delete',exact:true}).click();
 await page.getByRole('button',{name:'Delete observation',exact:true}).click();
 await page.getByRole('heading',{name:/Every journal starts/}).waitFor();
 if (engine==='chromium') {
  await page.getByRole('button',{name:'New observation'}).click();
  await page.getByRole('dialog',{name:'New observation'}).waitFor();
  await page.reload();
  assert.deepEqual(unloadPrompts,['beforeunload'],'an untouched open editor must not prompt');
  await page.getByRole('button',{name:'New observation'}).click();
  await page.getByLabel('Field notes').fill('Intentional discard by reload');
  await page.reload();
  await page.getByRole('heading',{name:/Every journal starts/}).waitFor();
  assert.equal(await page.getByRole('dialog',{name:'New observation'}).isVisible(),false);
  assert.deepEqual(unloadPrompts,['beforeunload','beforeunload'],'confirming the browser prompt must allow reload');
 }
 assert.deepEqual(errors,[]);
 console.log(`Browser smoke passed (${engine}): journal/photo persistence, map marker editing, checklist persistence, ranked stats, CSV import, atomic backup restore, 390px layout.${engine==='chromium'?' Native draft warning passed.':''}`);
 } finally {
  try { await context?.close(); }
  finally {
   try { await browser?.close(); }
   finally { if (profile) fs.rmSync(profile, { recursive: true, force: true, maxRetries: 2 }); }
  }
 }
})().catch(error=>{console.error(error);process.exit(1)});
