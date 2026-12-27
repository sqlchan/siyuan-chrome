const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const path = require("node:path");
const {test} = require("node:test");
const {createContentDOM} = require("./helpers/content-dom");

const fixture = readFileSync(path.join(__dirname, "fixtures/github-profile.html"), "utf8");
const profileURL = "https://github.com/example-org";
const repoNoise = "REPOSITORY_LIST_SHOULD_NOT_BE_CLIPPED";

for (const expSpan of [false, true]) {
    test(`GitHub profile clipping extracts the rendered profile README with span recognition ${expSpan}`, async t => {
        const {window, document, messages} = createContentDOM(t, fixture, {url: profileURL, expSpan});
        await window.clipArticle(1);
        const upload = messages.find(message => message.func === "upload-copy");
        assert.ok(upload, "GitHub profile clipping sends content for upload");
        assert.equal(upload.data.title, "Example Org");
        assert.equal(upload.data.siteName, "GitHub");
        assert.equal(upload.data.excerpt, "An independent developer community for useful tools. - Example Org");
        assert.equal(upload.data.href, profileURL);
        assert.ok(!upload.data.dom.includes(repoNoise), "the repository listing is not part of the clipped profile");

        const result = document.createElement("div");
        result.innerHTML = upload.data.dom;
        assert.deepEqual(
            Array.from(result.querySelectorAll("h1, h2, h3, h4, h5, h6"), heading => `${heading.tagName}:${heading.textContent}`),
            [
                "H1:Example Org",
                "H3:An independent developer community",
                "H2:Get started",
                "H2:Code sample",
            ],
        );
        assert.equal(result.querySelector("h1")?.textContent, "Example Org",
            "the README heading retains its original level instead of becoming a generic article title");
        assert.equal(result.querySelector(".markdown-heading"), null, "GitHub heading wrappers are removed");
        assert.equal(result.querySelector("a.anchor"), null, "GitHub permalink controls are removed");
        assert.equal(result.querySelector("svg"), null, "GitHub heading icons are removed");
        assert.equal(result.querySelector("markdown-accessiblity-table, markdown-accessibility-table"), null);
        assert.equal(result.querySelectorAll("table").length, 2);
        assert.deepEqual(Array.from(result.querySelectorAll("table"), table => table.rows.length), [3, 2]);
        assert.match(result.querySelector("table").textContent, /Browse projects.*Featured projects.*All repositories/s);
        assert.equal(result.querySelector("p code")?.textContent, "README.md");
        assert.match(result.querySelector("pre code").textContent, /const answer = 42;\s+console\.log\(answer\);/);
        assert.equal(result.querySelector("blockquote")?.textContent, "Build tools that people enjoy using.");
        assert.deepEqual(Array.from(result.querySelectorAll("li"), item => item.textContent), [
            "First principle",
            "Second principle",
        ]);
        assert.ok(Array.from(result.querySelectorAll("strong"), item => item.textContent).includes("contribution guide"));
        assert.match(result.querySelector("sub").textContent, /^This is an independent community project\./);

        assert.equal(result.querySelectorAll("img").length, 2);
        const mascot = result.querySelector('img[alt="Example Org mascot"]');
        assert.ok(mascot);
        assert.equal(mascot.getAttribute("src"),
            "https://raw.githubusercontent.com/example-org/.github/main/profile/assets/mascot.png");
        assert.equal(mascot.getAttribute("width"), "96");
        assert.equal(mascot.getAttribute("height"), "96");
        assert.equal(mascot.closest("a")?.getAttribute("href"), "https://example.org/");
        assert.equal(result.querySelector('img[alt="Architecture diagram"]')?.getAttribute("src"),
            "https://github.com/example-org/community/raw/main/assets/architecture.png");

        const links = Array.from(result.querySelectorAll("a"), link => [link.textContent, link.getAttribute("href")]);
        assert.ok(links.some(([text, href]) =>
            "简体中文" === text && "https://github.com/example-org/.github/blob/main/profile/README.zh-CN.md" === href));
        assert.ok(links.some(([text, href]) =>
            "Featured projects" === text && "https://example.org/#projects" === href));
        assert.ok(links.some(([text, href]) =>
            "Read the notice" === text && "https://github.com/example-org/.github/blob/main/profile/NOTICE.md" === href));
        assert.ok(links.every(([, href]) => /^https?:/.test(href)), "README links are resolved to absolute URLs");
        assert.ok(document.querySelector("article.markdown-body.entry-content .markdown-heading"),
            "the live GitHub page is not edited");
    });
}

test("GitHub profile README preparation is not applied to other pages or profiles without a README", t => {
    for (const sourceURL of [
        "https://github.com/example-org/repository-one",
        "https://github.com/example-org/repository-one/tree/main/docs",
        "https://github.com/settings",
        "https://github.com/",
        "https://gist.github.com/example-org",
        "https://github.com.example.com/example-org",
        "https://notgithub.com/example-org",
        "https://example.com/example-org",
        "not a URL",
    ]) {
        const {window, document} = createContentDOM(t, fixture, {url: "https://example.com/"});
        const clone = document.cloneNode(true);
        const original = clone.documentElement.outerHTML;
        assert.equal(window.siyuanPrepareGitHubProfile(clone, sourceURL), null, sourceURL);
        assert.equal(clone.documentElement.outerHTML, original, sourceURL);
    }
    const withoutReadme = fixture.replace(/<article class="markdown-body[\s\S]*?<\/article>/, "");
    assert.notEqual(withoutReadme, fixture);
    const {window, document} = createContentDOM(t, withoutReadme, {url: profileURL});
    assert.equal(window.siyuanPrepareGitHubProfile(document.cloneNode(true), profileURL), null);
});

for (const sourceURL of [
    "https://github.com/example-org/",
    "https://www.github.com/example-org?tab=overview",
    "https://github.com/orgs/example-org",
]) {
    test(`GitHub profile README preparation recognizes ${sourceURL}`, t => {
        const {window, document} = createContentDOM(t, fixture, {url: "https://github.com/example-org"});
        const prepared = window.siyuanPrepareGitHubProfile(document.cloneNode(true), sourceURL);
        assert.ok(prepared);
        assert.equal(prepared.title, "Example Org");
        assert.equal(prepared.siteName, "GitHub");
        assert.match(prepared.content, /<h1[^>]*>Example Org<\/h1>/);
        assert.doesNotMatch(prepared.content, new RegExp(repoNoise));
    });
}
