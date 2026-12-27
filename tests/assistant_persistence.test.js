const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const server=fs.readFileSync(require.resolve('../server'),'utf8');
test('workspace assistant endpoint requires authenticated user',()=>assert.match(server,/app\.post\("\/api\/workspace\/assistant\/ask", auth\.requireUser/));
test('assistant loads conversation with tenant and owner predicates',()=>assert.match(server,/SELECT id,title,messages FROM conversations WHERE id=\$1 AND tenant_id=\$2 AND user_id=\$3/));
test('assistant saves both user prompt and model reply',()=>{assert.match(server,/UPDATE conversations SET messages=\$1::jsonb,updated_at=now\(\)/);assert.match(server,/role:"user",text:savedUserText\.slice\(0,12000\)/);assert.match(server,/role:"model",text:String\(reply\)/);});
test('assistant route enforces input and serialized history limits',()=>{assert.match(server,/Message is required/);assert.match(server,/Message is too long/);assert.match(server,/serialized\.length>2000000/);});
test('main UI creates, loads, and uses persistent workspace conversations',()=>{assert.match(server,/async function ensureWorkspaceConversation\(\)/);assert.match(server,/async function loadWorkspaceConversation\(\)/);assert.match(server,/fetch\("\/api\/workspace\/assistant\/ask"/);});
test('empty conversation deep link displays the welcome state without calling missing reset helper',()=>{
 assert.match(server,/if \(!messages\.length\) \{[\s\S]*?id="welcomeMsg"/);
 assert.doesNotMatch(server,/if \(!messages\.length\) resetChat\(\)/);
});

test('assistant route allowlists modes and bounds user-controlled preferences',()=>{
 assert.match(server,/allowedModes=new Set\(\["chat","synthesis","report","slides","research","book"\]\)/);
 assert.match(server,/allowedModes\.has\(requestedMode\)\?requestedMode:"chat"/);
 assert.match(server,/customStyle\.length>2000\|\|ownerName\.length>120\|\|ownerBio\.length>2000/);
});
test('assistant truncates persisted history entries before model submission',()=>{
 assert.match(server,/m\.text\.slice\(0,12000\)/);
 assert.match(server,/history\.slice\(-10\)/);
});

test('assistant route accepts validated, size-bounded photos without persisting image bytes',()=>{
 assert.match(server,/parseDataUrl\(body\.imageDataUrl\)/);
 assert.match(server,/Invalid image data/);
 assert.match(server,/parsedImg\.base64\.length>8000000/);
 assert.match(server,/inlineData:\{mimeType:parsedImg\.mimeType,data:parsedImg\.base64\}/);
 assert.match(server,/savedUserText=\(parsedImg\?"\[Photo\] ":""\)\+message/);
 assert.doesNotMatch(server,/role:"user",text:parsedImg/);
});
test('main UI sends photo prompts through the persistent workspace endpoint when signed in',()=>{
 assert.doesNotMatch(server,/if \(!photoToSend && await ensureWorkspaceConversation\(\)\)/);
 assert.match(server,/if \(await ensureWorkspaceConversation\(\)\) \{\s*res = await fetch\("\/api\/workspace\/assistant\/ask"/);
});

test('workspace image generation is authenticated, rate limited and validates source images',()=>{
 assert.match(server,/app\.post\("\/api\/workspace\/assistant\/image", auth\.requireUser, security\.rateLimit\(/);
 assert.match(server,/async function handleImageGeneration\(req, res\)/);
 assert.match(server,/app\.post\("\/api\/image", handleImageGeneration\)/);
 assert.match(server,/parsedSourceImg\.base64\.length > 8000000/);
 assert.match(server,/sourceImageDataUrl && !parsedSourceImg/);
});
test('main UI sends image generation through the workspace endpoint when signed in',()=>{
 assert.match(server,/useWorkspace \? "\/api\/workspace\/assistant\/image" : "\/api\/image"/);
 assert.match(server,/useWorkspace\s*\? \{ "Content-Type": "application\/json", "X-CSRF-Token": workspaceCsrfToken \}/);
});
