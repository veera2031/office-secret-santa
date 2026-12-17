const $ = (id) => document.getElementById(id);
let adminKey = "";
let currentIdentity = null;
let latestStatus = {count:0,drawStarted:false};

function message(el, text, kind="") { el.textContent=text; el.className=`message ${kind}`; }
async function api(url, options={}) {
  const headers = {"Content-Type":"application/json", ...(options.headers||{})};
  const response = await fetch(url,{...options,headers});
  const data = await response.json().catch(()=>({error:"Unexpected server response."}));
  if(!response.ok) throw new Error(data.error || "Request failed.");
  return data;
}
function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
async function refreshStatus() {
  try {
    latestStatus = await api("/api/status");
    $("groupStatus").textContent = latestStatus.drawStarted
      ? `🎁 Draw is live · ${latestStatus.count} colleagues`
      : `${latestStatus.count} colleagues added · Waiting for organizer`;
  } catch { $("groupStatus").textContent = "Office gift exchange"; }
}
$("organizerLink").addEventListener("click",()=>{$("organizerPanel").classList.remove("hidden");$("participantPanel").classList.add("hidden");});
$("closeOrganizer").addEventListener("click",()=>{$("organizerPanel").classList.add("hidden");$("participantPanel").classList.remove("hidden");});

$("identityForm").addEventListener("submit", async (e)=>{
  e.preventDefault();
  const name=$("participantName").value.trim(), code=$("participantCode").value.trim();
  currentIdentity={name,code};
  try {
    const data=await api("/api/participant/lookup",{method:"POST",body:JSON.stringify(currentIdentity)});
    renderParticipant(data);
    message($("participantMessage"),"Your details were verified.","success");
  } catch(err) { message($("participantMessage"),err.message,"error"); }
});

function renderParticipant(data) {
  $("identityForm").classList.add("hidden");
  const area=$("participantArea");
  area.classList.remove("hidden");
  const wishlistForm = `
    <div class="section-heading"><div><div class="eyebrow">YOUR GIFT IDEAS</div><h2>Your wishlist</h2></div><span class="step">02 / 03</span></div>
    <form id="wishlistForm" class="stack">
      <label for="wish">What gifts would you like?</label>
      <textarea id="wish" rows="3" maxlength="1500" placeholder="Example: Watch, wallet, books, headphones..." required>${escapeHtml(data.wishlist)}</textarea>
      <label for="avoid">Anything you don't want? (Optional)</label>
      <input id="avoid" maxlength="500" placeholder="Example: Perfume" value="${escapeHtml(data.avoid)}">
      <p class="hint">Add at least one gift idea before revealing your recipient. You can update your wishlist later.</p>
      <button class="btn secondary" type="submit">Save / Update wishlist</button>
    </form>
    <div id="wishlistMessage" class="message"></div>`;
  let revealArea = "";
  if (!data.drawStarted) {
    revealArea = `<div class="pending">Your details are verified. The organizer has not started the draw yet. Your recipient will be available after the draw begins.</div>`;
  } else if (!data.wishlist.trim()) {
    revealArea = `<div class="pending">Add and save your gift wishlist first. The reveal button will become available after that.</div>`;
  } else {
    revealArea = `<div class="section-heading"><div><div class="eyebrow">THE BIG REVEAL</div><h2>Ready to discover?</h2></div><span class="step">03 / 03</span></div>
      <button class="btn primary" id="revealRecipient" type="button">🎁 Reveal my Secret Santa recipient</button>
      <div id="recipientResult"></div>`;
  }
  area.innerHTML = `<div class="success-tag">Welcome, ${escapeHtml(data.name)}</div>${wishlistForm}${revealArea}`;
  $("wishlistForm").addEventListener("submit", async (e)=>{
    e.preventDefault();
    try {
      await api("/api/participant/wishlist",{method:"POST",body:JSON.stringify({...currentIdentity,wishlist:$("wish").value,avoid:$("avoid").value})});
      message($("wishlistMessage"),"Your wishlist has been saved.","success");
      await reloadParticipant();
    } catch(err) { message($("wishlistMessage"),err.message,"error"); }
  });
  const revealButton = $("revealRecipient");
  if (revealButton) revealButton.addEventListener("click", revealMyRecipient);
}
async function revealMyRecipient() {
  const target = $("recipientResult");
  try {
    const data = await api("/api/participant/reveal",{method:"POST",body:JSON.stringify(currentIdentity)});
    const r = data.recipient;
    target.innerHTML = `
      <div class="recipient"><div class="eyebrow">YOUR SECRET RECIPIENT</div><div class="name">${escapeHtml(r.name)} 🎁</div><span class="success-tag">Assignment locked</span></div>
      <div class="wishlist-box">
        <h3>${r.wishlist || r.avoid ? "Their gift wishlist" : "Wishlist not submitted yet"}</h3>
        ${r.wishlist ? `<p><b>Gift ideas:</b><br>${escapeHtml(r.wishlist)}</p>` : `<div class="pending">Your recipient hasn't added gift ideas yet. Check again later — your assignment will stay the same.</div>`}
        ${r.avoid ? `<p><b>Things to avoid:</b><br>${escapeHtml(r.avoid)}</p>` : ""}
      </div>
      <button class="btn secondary" id="refreshRecipient" type="button">↻ Check wishlist again</button>`;
    $("refreshRecipient").addEventListener("click", revealMyRecipient);
  } catch(err) { target.innerHTML = `<div class="message error">${escapeHtml(err.message)}</div>`; }
}
async function reloadParticipant() {
  try { renderParticipant(await api("/api/participant/lookup",{method:"POST",body:JSON.stringify(currentIdentity)})); }
  catch(err) { message($("participantMessage"),err.message,"error"); }
}

$("unlockAdmin").addEventListener("click", async ()=>{
  adminKey=$("adminKey").value;
  try { await loadAdmin(); $("adminLogin").classList.add("hidden");$("adminArea").classList.remove("hidden"); }
  catch(err) { message($("adminMessage"),err.message,"error"); }
});
async function adminApi(url,options={}) {
  return api(url,{...options,headers:{"x-admin-key":adminKey,...(options.headers||{})}});
}
async function loadAdmin() {
  const data=await adminApi("/api/admin/participants");
  $("adminSummary").textContent=`${data.participants.length} participants · ${data.drawStarted?"Draw started and locked":"Draw not started"}`;
  $("startDraw").disabled=data.drawStarted || data.participants.length<2;
  $("addNames").disabled=data.drawStarted || data.participants.length>0;
  // The organizer can reset the group even after the draw has been finalized.
  // Resetting deletes the old draw and unlocks the form for a completely new group.
  $("clearGroup").disabled=data.participants.length===0;
  $("namesInput").disabled=data.drawStarted || data.participants.length>0;
  if(data.drawStarted) {
    await loadAssignments();
  } else {
    $("assignmentResults").classList.add("hidden");
  }
}
async function loadAssignments() {
  const data = await adminApi("/api/admin/assignments");
  const rows = data.assignments.map(x =>
    `<tr><td>${escapeHtml(x.giver_name)}</td><td>${escapeHtml(x.recipient_name)}</td></tr>`
  ).join("");
  $("assignmentTable").innerHTML = `
    <table class="code-table">
      <thead><tr><th>Gift giver</th><th>Secret recipient</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <button class="btn secondary" id="downloadAssignments">Download assignments CSV</button>`;
  $("assignmentResults").classList.remove("hidden");
  $("downloadAssignments").addEventListener("click", () => {
    const csv = ["Gift Giver,Secret Recipient", ...data.assignments.map(x =>
      `"${x.giver_name.replace(/"/g,'""')}","${x.recipient_name.replace(/"/g,'""')}"`
    )].join("\\r\\n");
    const blob = new Blob([csv], {type:"text/csv;charset=utf-8"});
    const url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = "secret-santa-assignments.csv"; a.click();
    URL.revokeObjectURL(url);
  });
}
$("addNames").addEventListener("click",async ()=>{
  const names=$("namesInput").value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  try {
    const data=await adminApi("/api/admin/participants",{method:"POST",body:JSON.stringify({names})});
    const rows=data.codes.map(x=>`<tr><td>${escapeHtml(x.name)}</td><td class="code">${escapeHtml(x.code)}</td></tr>`).join("");
    $("codeResults").innerHTML=`<div class="notice"><b>Important:</b> These codes are shown only once. Download this CSV now and send each person only their own code.</div><table class="code-table"><thead><tr><th>Colleague</th><th>Private code</th></tr></thead><tbody>${rows}</tbody></table><button class="btn secondary" id="downloadCodes">Download private codes CSV</button>`;
    $("codeResults").classList.remove("hidden");
    $("downloadCodes").addEventListener("click",()=>downloadCsv(data.codes));
    message($("adminMessage"),data.message,"success");
    await loadAdmin(); await refreshStatus();
  } catch(err) { message($("adminMessage"),err.message,"error"); }
});
function downloadCsv(rows) {
  const csv=["Name,Private Participant Code",...rows.map(x=>`"${x.name.replace(/"/g,'""')}","${x.code}"`)].join("\r\n");
  const blob=new Blob([csv],{type:"text/csv;charset=utf-8"});
  const url=URL.createObjectURL(blob), a=document.createElement("a");
  a.href=url;a.download="secret-santa-private-codes.csv";a.click();URL.revokeObjectURL(url);
}
$("startDraw").addEventListener("click",async ()=>{
  if(!confirm("Start the draw now? The participant list and all assignments will be permanently locked.")) return;
  try { const data=await adminApi("/api/admin/draw",{method:"POST",body:"{}"});message($("adminMessage"),data.message,"success");await loadAdmin();await refreshStatus(); }
  catch(err) { message($("adminMessage"),err.message,"error"); }
});
$("clearGroup").addEventListener("click",async ()=>{
  if(!confirm("DELETE AND RESET THIS GROUP? This removes every participant, private code, wishlist and Secret Santa assignment, even if the draw has started. You will be able to create a new group afterwards. This cannot be undone.")) return;
  try { const data=await adminApi("/api/admin/clear",{method:"POST",body:"{}"});$("namesInput").disabled=false;$("namesInput").value="";$("codeResults").classList.add("hidden");message($("adminMessage"),data.message + " You can now add a new group.","success");await loadAdmin();await refreshStatus(); }
  catch(err) { message($("adminMessage"),err.message,"error"); }
});
refreshStatus();
