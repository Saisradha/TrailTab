"use strict";
// Run with Node >=22 and an installed Chromium browser (set CHROME_BIN if needed).
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { once } = require("node:events");

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const browserPath = process.env.CHROME_BIN || (process.platform === "win32" ?
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" : "/usr/bin/chromium");
const dist = path.resolve(__dirname, "../dist");
const contentType = {".html":"text/html; charset=utf-8", ".css":"text/css; charset=utf-8",
  ".js":"text/javascript; charset=utf-8", ".svg":"image/svg+xml", ".webp":"image/webp"};

async function run() {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), "trailtab-chrome-"));
  const portFile = path.join(profile, "DevToolsActivePort");
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://localhost");
      const local = path.resolve(dist, "." + (url.pathname === "/" ? "/index.html" : url.pathname));
      if (!local.startsWith(dist + path.sep)) throw Error();
      res.end(await fs.readFile(local).then(bytes => {
        res.setHeader("Content-Type", contentType[path.extname(local)] || "application/octet-stream");
        return bytes;
      }));
    } catch { res.statusCode = 404; res.end(); }
  });
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  let child, socket, command;
  const browserErrors = [];
  const stopBrowser = async () => {
    socket?.close();
    if (child?.exitCode === null && child.signalCode === null) {
      child.kill();
      await Promise.race([once(child,"exit").catch(()=>{}), delay(3000)]);
    }
    socket = null;
    child = null;
  };
  const startBrowser = async () => {
    await fs.rm(portFile,{force:true});
    child = spawn(browserPath, ["--headless=new","--disable-gpu","--no-first-run",
      "--disable-background-networking","--window-size=1280,900","--remote-debugging-port=0",
      "--remote-debugging-address=127.0.0.1","--user-data-dir="+profile,"about:blank"],
      {stdio:"ignore"});
    let spawnError; child.on("error", e => { spawnError=e; });
    let targets;
    for (let i=0;i<120;i++) {
      if (spawnError) throw spawnError;
      try {
        const port=(await fs.readFile(portFile,"utf8")).split("\n")[0];
        targets=await (await fetch("http://127.0.0.1:"+port+"/json/list")).json();
        if(targets.some(t=>t.type==="page")) break;
      } catch {}
      await delay(100);
    }
    const target = targets?.find(t=>t.type==="page");
    if(!target) throw Error("Could not find isolated Chromium page");
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve,reject)=>{
      socket.addEventListener("open",resolve,{once:true});
      socket.addEventListener("error",reject,{once:true});
    });
    const pending = new Map();
    let id = 0;
    socket.addEventListener("message", ({data})=>{
      const msg=JSON.parse(data);
      if(msg.method==="Runtime.exceptionThrown")
        browserErrors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
      if (msg.id && pending.has(msg.id)) {
        const {resolve,reject,timer}=pending.get(msg.id); pending.delete(msg.id); clearTimeout(timer);
        if(msg.error) reject(Error(msg.error.message)); else resolve(msg.result);
      }
    });
    command=(method,params={}) => new Promise((resolve,reject)=>{
      const next=++id;
      const timer=setTimeout(()=>{ pending.delete(next); reject(Error(method+" timed out")); },8000);
      pending.set(next,{resolve,reject,timer});
      socket.send(JSON.stringify({id:next,method,params}));
    });
    await command("Runtime.enable");
    await command("Page.enable");
  };
  const evaluate = async (expression) => {
    const result=await command("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
    if(result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  };
  const call = (fn,...args) => evaluate("(" + fn + ")(..." + JSON.stringify(args) + ")");
  const settle = () => delay(120);
  const click = async (selector, contains) => {
    await call((sel, text) => {
      const e=[...document.querySelectorAll(sel)].find(el => text == null || el.textContent.includes(text));
      if(!e) throw Error("Missing UI element "+sel+" "+text);
      e.click();
    }, selector, contains ?? null);
    await settle();
  };
  const action = (name) => click('[data-action="'+name+'"]');
  const fill = async (selector,value) => {
    await call((sel,v) => {
      const element=document.querySelector(sel);
      if(!element) throw Error("Missing form field "+sel);
      element.value=v; element.dispatchEvent(new Event("input",{bubbles:true}));
    }, selector,value);
  };
  const submit = async (form) => {
    await call(sel=>document.querySelector(sel).requestSubmit(),form); await settle();
  };
  const addExpense = async (name,amount,category="Activities") => {
    await action("expense");
    await fill("#expense-form [name=description]",name);
    await fill("#expense-form [name=amount]",String(amount));
    await fill("#expense-form [name=category]",category);
    await submit("#expense-form");
  };
  const openReceipt=(name)=>click('[data-action="receipt"]',name);
  const title=()=>evaluate("document.querySelector('#dialog-title')?.textContent");
  const visible=()=>evaluate("document.body.innerText");
  const isOpen=()=>evaluate("document.querySelector('#dialog').open");
  const nav=async (view)=>{
    await click('nav a[href="#'+view+'"]');
    await call((hash)=>{if(location.hash!==hash)throw Error("Navigation failed");},"#"+view);
  };
  const budget=()=>evaluate("document.querySelector('.budget-panel').innerText");
  const storage=()=>evaluate('JSON.parse(localStorage.getItem("trailtab.trip.v1"))');
  const reload=async()=>{await command("Page.reload"); await delay(400);};
  const ready=async()=> {
    await command("Page.navigate",{url:origin+"/"});
    for(let i=0;i<20;i++) { await delay(80); if(await evaluate("!!document.querySelector('.hero')")) return; }
    throw Error("TrailTab dashboard did not render");
  };
  const screenshot=async(name)=>{
    if(!process.env.TRAILTAB_SCREENSHOTS) return;
    const result=await command("Page.captureScreenshot",{format:"png",fromSurface:true});
    await fs.mkdir(process.env.TRAILTAB_SCREENSHOTS,{recursive:true});
    await fs.writeFile(path.join(process.env.TRAILTAB_SCREENSHOTS,name+".png"),Buffer.from(result.data,"base64"));
  };
  try {
    await startBrowser(); await ready();
    assert.match(await visible(),/Munnar field trip/);
    await action("budget-edit"); await fill("#budget-form [name=amount]","20000"); await submit("#budget-form");
    assert.match(await budget(), /40%/);
    await addExpense("Lakeside hike",7000);
    assert.match(await budget(), /75%/);
    assert.match(await budget(), /5,000/);
    await addExpense("Group spa",3000);
    assert.match(await budget(), /90%/); assert.match(await budget(), /Warning!/);
    await addExpense("Evening coach",2000,"Transport");
    assert.match(await budget(), /100%/); assert.match(await budget(), /reached your/);
    await addExpense("Park passes",2000);
    assert.match(await budget(), /110%/); assert.match(await budget(), /exceeded.*2,000/);
    assert.equal(await evaluate("document.querySelector('.budget-track').getAttribute('aria-valuenow')"),"100");
    await screenshot("01-budget-desktop");
    console.log("PASS: Budget thresholds, visual cap, actual percentage, and rupee amounts.");

    await addExpense("Travel snacks",500,"Food");
    assert.equal(await isOpen(),false);
    await addExpense("Travel snacks",500,"Food");
    assert.match(await visible(),/looks similar/);
    assert.match(await visible(), /New entry/);
    assert.equal(await evaluate("document.querySelector('#dialog [data-action=expense-continue]').textContent.trim()"),"Add Anyway");
    await screenshot("02-expense-detective");
    await click('#dialog [data-action="close"]',"Cancel");
    await nav("expenses");
    assert.equal(await evaluate("[...document.querySelectorAll('.expense-title')].filter(e=>e.textContent==='Travel snacks').length"),1);
    await addExpense("Travel snacks",500,"Food"); await action("expense-continue");
    assert.equal(await evaluate("[...document.querySelectorAll('.expense-title')].filter(e=>e.textContent==='Travel snacks').length"),2);
    await openReceipt("Group spa"); await action("expense-edit"); await submit("#expense-form");
    assert.equal(await isOpen(),false);
    await addExpense("Supper",400,"Food");
    assert.equal(await isOpen(),false);
    // Editing into a duplicate must clearly confirm a change, not a new receipt.
    const activeExpenses = async () => {
      const book = await storage();
      return book.trips.find(t => t.id === book.activeTripId).expenses;
    };
    const beforeEdit = await activeExpenses();
    const supper = beforeEdit.find(e => e.description === "Supper");
    assert.ok(supper);
    const prepareDuplicateEdit = async () => {
      await openReceipt("Supper"); await action("expense-edit");
      await fill("#expense-form [name=description]", "Travel snacks");
      await fill("#expense-form [name=amount]", "500");
      await submit("#expense-form");
      assert.match(await title(), /Expense Detective/);
      assert.match(await visible(), /Proposed changes/);
      assert.equal(await evaluate("document.querySelector('#dialog [data-action=expense-continue]').textContent.trim()"), "Save Changes Anyway");
      assert.equal(await evaluate("document.querySelector('#dialog [data-action=expense-revise]').textContent.trim()"), "Revise Changes");
    };
    await prepareDuplicateEdit();
    await click('#dialog [data-action="close"]', "Cancel");
    assert.deepEqual(await activeExpenses(), beforeEdit);
    await prepareDuplicateEdit();
    await action("expense-revise");
    assert.equal(await evaluate("document.querySelector('#expense-form [name=description]').value"),"Travel snacks");
    await submit("#expense-form"); await action("expense-continue");
    const afterEdit = await activeExpenses();
    assert.equal(afterEdit.length, beforeEdit.length);
    const edited = afterEdit.find(e => e.id === supper.id);
    assert.equal(edited.createdAt, supper.createdAt);
    assert.equal(edited.description, "Travel snacks");
    assert.equal(edited.total, 50000);
    await addExpense("Huge catering",10000,"Food");
    assert.match(await visible(),/significantly higher/);
    await click('#dialog [data-action="close"]',"Cancel");
    console.log("PASS: Duplicate warning/cancel/override, safe edit with duplicate confirmation, and high expense warning.");

    // Run the requested settled-refund case in a separate trip.
    await action("tools"); await action("new-form"); await fill("#trip-form [name=title]","Refund pilot");
    await submit("#trip-form");
    for(const member of ["Rahul","Priya","Arjun","Sneha"]) {
      await fill("#member-form [name=name]",member); await submit("#member-form");
    }
    await action("close");
    await addExpense("Rafting",1200); await nav("settlements");
    for(let index=0;index<3;index++) {
      await action("settle"); await action("tx-full"); await submit("#tx-payment-form");
      assert.equal(await isOpen(),false);
    }
    assert.match(await visible(),/All expenses settled/);
    await action("members"); await fill("#member-form [name=name]","Late joiner");
    await submit("#member-form"); await action("close");
    await nav("overview");
    assert.match(await budget(),/Set budget/);
    await action("budget-edit"); await fill("#budget-form [name=amount]","2000"); await submit("#budget-form");
    await openReceipt("Rafting"); await action("tx-refund");
    await fill("#tx-refund-form [name=amount]","1400"); await submit("#tx-refund-form");
    assert.match(await visible(),/no greater than/);
    await fill("#tx-refund-form [name=amount]","400");
    assert.match(await visible(),/Refund distribution preview/);
    await submit("#tx-refund-form");
    assert.match(await title(),/Confirm vendor refund/);
    await screenshot("03-refund-confirmation");
    await action("tx-refund-confirm");
    assert.match(await budget(), /800/);
    await nav("settlements");
    assert.equal(await evaluate("[...document.querySelectorAll('.pending-list')][0].querySelectorAll('.transfer').length"),3);
    assert.equal(await evaluate("[...document.querySelectorAll('.pending-list')][0].querySelectorAll('.transfer-line > strong')[0].textContent"),"₹100");
    await reload(); assert.match(await visible(),/Rafting.*received by Rahul/);
    assert.equal((await storage()).trips.find(t=>t.title==="Refund pilot").refunds[0].shares.length,4);
    await action("tx-reverse-refund"); await action("tx-reversal-confirm");
    assert.match(await visible(),/All expenses settled/);
    assert.match(await visible(),/Reversed/);
    await nav("overview");
    assert.match(await budget(),/1,200/);
    console.log("PASS: Refund after settlement, payer owes three ₹100 repayments, later member excluded, maximum enforced, persisted and reversed.");

    await action("tools"); await action("new-form"); await fill("#trip-form [name=title]","Payment pilot");
    await submit("#trip-form");
    for(const member of ["Rahul","Arjun"]) {
      await fill("#member-form [name=name]",member); await submit("#member-form");
    }
    await action("close");
    await addExpense("Hotel share",2000,"Stay");
    await nav("settlements"); await action("settle"); await action("tx-partial");
    await fill("#tx-payment-form [name=amount]","1100"); await submit("#tx-payment-form");
    assert.match(await visible(),/Enter less/);
    await fill("#tx-payment-form [name=amount]","400");
    assert.equal(await evaluate("document.querySelector('#tx-payment-remaining').textContent"),"₹600");
    await fill("#tx-payment-form [name=method]","UPI");
    await screenshot("04-partial-repayment");
    await submit("#tx-payment-form");
    await reload();
    assert.match(await visible(),/600/); assert.match(await visible(),/UPI/);
    await nav("overview"); await addExpense("Taxi",200,"Transport"); await nav("settlements");
    assert.match(await visible(),/700/);
    await action("tx-reverse-payment"); await action("tx-reversal-confirm");
    assert.match(await visible(),/1,100/); assert.match(await visible(),/Reversed/);
    const data=(await storage()).trips;
    assert.equal(data.find(t=>t.title==="Refund pilot").budget,200000);
    assert.equal(data.find(t=>t.title==="Munnar field trip").budget,2000000);
    assert.equal(data.find(t=>t.title==="Payment pilot").payments.length,1);
    console.log("PASS: Partial payment validation, remaining amount, refresh, future expense, undo audit, and trip isolation.");

    await command("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:true});
    await settle();
    assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"),true);
    await screenshot("05-activity-mobile");
    await command("Emulation.clearDeviceMetricsOverride");
    assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"),true);
    await command("Browser.close").catch(()=>{}); await stopBrowser();
    await startBrowser(); await ready();
    assert.match(await visible(),/Payment pilot/);
    assert.equal((await storage()).trips.length,3);
    await nav("settlements"); assert.match(await visible(),/Reversed/);
    assert.deepEqual(browserErrors, []);
    console.log("PASS: 390px mobile / 1280px desktop layout, Chromium restart persistence, no uncaught browser exceptions.");
  } finally {
    await stopBrowser();
    server.close();
    await fs.rm(profile,{recursive:true,force:true,maxRetries:4,retryDelay:200}).catch(()=>{});
  }
}

run().catch(error => { console.error(error); process.exitCode=1; });
