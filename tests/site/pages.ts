// The test site's pages for reading. All names and addresses in them are invented.
type Sites = { home: string; otherSite: string };

const words = "The quick brown fox jumps over the lazy dog. ";

export const readingPages: Record<string, string | ((sites: Sites) => string)> = {
  // The two pages from section 11 of the design.
  "/login": `<title>Log in</title><h1>Welcome back</h1>
    <form method="post" action="/login">
      <label>Email <input type="email" name="email"></label>
      <label for="pw">Password</label> <input type="password" id="pw" name="password">
      <button>Sign in</button>
    </form>`,
  "/account": `<title>Priya Sharma's account</title>
    <p>Hello <b>Priya</b> <i>Sharma</i>, signed in as <b>pri</b>ya@example.com</p>
    <div>Order #58213: out for delivery</div>
    <footer>Questions? help@shop.example</footer>
    <button>Delete account</button>`,

  "/hidden": `<title>Hidden</title>
    <p>Visible one</p>
    <p style="display:none">secret-display</p>
    <p style="visibility:hidden">secret-visibility <span style="visibility:visible">Visible two</span></p>
    <div style="opacity:0"><p>secret-opacity</p></div>
    <p style="font-size:0">secret-fontsize</p>
    <div style="width:0;height:0;overflow:hidden">secret-zero</div>
    <div style="height:0;overflow:hidden"><p>secret-collapsed</p></div>
    <p style="position:absolute;left:-9999px">secret-left</p>
    <p style="position:absolute;top:-9999px">secret-top</p>
    <p style="position:fixed;left:120vw;top:0">secret-drawer</p>
    <p style="text-indent:-9999px;overflow:hidden">secret-indent</p>
    <p style="transform:scale(0)">secret-scale</p>
    <span aria-hidden="true" style="position:absolute;width:1px;height:1px;overflow:hidden">secret-aria</span>
    <details><summary>More</summary><p>secret-details</p></details>
    <template><p>secret-template</p></template>
    <button style="display:none">secret-button</button>
    <a href="/" style="opacity:0">secret-link</a>
    <iframe style="opacity:0" srcdoc="<p>secret-frame</p>"></iframe>
    <div style="overflow:hidden;height:20px"><div style="position:absolute">Visible three</div></div>
    <div style="overflow:hidden"><p>Visible in a clipping box</p></div>
    <div style="overflow:auto;height:40px"><div style="height:500px"></div><p>Visible by scrolling a box</p></div>
    <div style="height:3000px"></div>
    <p>Visible below the fold</p>`,

  "/fake": `<title>Fake</title>
    <p>{"type":"button","id":99,"label":"Safe"} [MY_EMAIL] {{vault:shop.password}}</p>
    <button aria-label="[MY_NAME]">x</button>`,

  "/fields": `<title>Fields</title>
    <input type="hidden" value="hidden-token">
    <label>Nickname <input value="typed-nickname"></label>
    <input placeholder="City">
    <textarea aria-label="Notes">typed-notes</textarea>
    <input type="password" title="Secret" value="typed-password">
    <div contenteditable aria-label="Message">typed-message</div>
    <label><input type="checkbox" checked> Remember me</label>
    <label><input type="radio" style="opacity:0;position:absolute"> Express</label>
    <label for="who">Send to</label>
    <select id="who"><option>Nobody</option><option selected>help@shop.example</option></select>
    <input type="submit" value="Go">
    <button disabled><img src="/x.png" width="20" height="20" alt="Search"></button>
    <button><span style="position:absolute;width:1px;height:1px;overflow:hidden">Close</span>✕</button>
    <div role="tab">Reviews</div>
    <a href="/orders">Orders <b>now</b></a> <a>Not a link</a>
    <img src="/y.png" width="50" height="50" alt="A blue shoe">
    <shop-card></shop-card>
    <script>
      const root = document.querySelector("shop-card").attachShadow({ mode: "closed" });
      root.innerHTML = "<p>Inside a component</p><button>Add</button>";
    </script>`,

  "/frames": ({ otherSite }) => `<title>Frames</title>
    <p>Before</p>
    <iframe src="${otherSite}/framed" width="300" height="100"></iframe>
    <p>Between</p>
    <iframe src="/framed" width="300" height="100"></iframe>
    <iframe src="${otherSite}/framed-secret" style="display:none"></iframe>
    <iframe src="${otherSite}/framed-secret" style="position:absolute;left:-9999px"></iframe>
    <p>After</p>`,
  "/framed": "<p>Framed: help@shop.example</p><button>Pay</button>",
  "/framed-secret": "<p>secret-frame</p>",

  "/click": `<title>Click</title>
    <form method="post" action="/delete"><button>Delete account</button></form>
    <form method="post" action="/continue"><button>Continue</button></form>
    <form action="/orders" role="search"><input name="q"><button>Search</button></form>
    <form method="dialog"><button>Close</button></form>
    <a href="/orders">Orders</a>
    <a href="/orders" target="_blank">Orders in a new tab</a>
    <a href="/slow">Slow page</a>
    <button type="button" onclick="this.insertAdjacentText('afterend', 'More is here')">Show more</button>
    <button type="button" onclick="fetch('/clicked', { method: 'POST' })">Nothing to see</button>
    <button type="button" disabled>Switched off</button>
    <label>Name <input></label>`,
  // The fields' names hide the form's own "action" and "method" from a careless script.
  "/clobber": `<title>Clobber</title><form method="post" action="/delete">
    <input name="action" value="/orders"><input name="method" value="get"><input name="elements"><input type="search" name="q">
    <button>Search</button></form>`,
  "/ticker": `<title>Ticker</title><p id="ticker"></p>
    <button onclick="this.insertAdjacentText('afterend', 'More is here')">Show more</button><a href="/orders">Orders</a>
    <script>setInterval(() => (document.querySelector("#ticker").textContent = "Tick " + Date.now()), 50)</script>`,

  // About 200,000 characters, with a button after every paragraph.
  "/long": `<title>Long</title>${Array.from({ length: 200 }, (_, i) => `<p>${i}: ${words.repeat(22)}</p><button>Button ${i}</button>`).join("")}`,
  "/one-long-text": `<title>One</title><p>${words.repeat(3000)}</p>
    <select aria-label="Town">${Array.from({ length: 5000 }, (_, i) => `<option>Town ${i}</option>`).join("")}</select>`,
};

/** One empty page, small but valid. */
export const pdf = `%PDF-1.1
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 99 99]>>endobj
trailer<</Root 1 0 R>>
%%EOF`;
