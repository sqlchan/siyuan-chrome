const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const path = require("node:path");
const {test} = require("node:test");
const {createContentDOM} = require("./helpers/content-dom");

const fixture = readFileSync(path.join(__dirname, "fixtures/x-translated-status.html"), "utf8");
const statusID = "2053872850101285137";
const statusURL = `https://x.com/example/status/${statusID}`;
const excludedMarkers = [
    "SCREEN_READER_SHOULD_NOT_BE_CLIPPED",
    "HIDDEN_ORIGINAL_SHOULD_NOT_BE_CLIPPED",
    "QUOTED_IN_MAIN_SHOULD_NOT_BE_CLIPPED",
    "TRENDING_SHOULD_NOT_BE_CLIPPED",
];

function wireShowMore(document) {
    const buttons = Array.from(document.querySelectorAll("button"))
        .filter(item => item.textContent.trim() === "显示更多");
    assert.ok(buttons.length, "fixture has a truncated reply");
    for (const button of buttons) {
        button.addEventListener("click", () => button.replaceWith(document.createTextNode(" 展开后的后半段。")));
    }
    return buttons[buttons.length - 1];
}

for (const expSpan of [false, true]) {
    test(`X article clipping extracts translated post and formatted replies with span recognition ${expSpan}`, async t => {
        const {window, document, messages} = createContentDOM(t, fixture, {url: statusURL, expSpan});
        const showMore = wireShowMore(document);
        await window.clipArticle(1);
        const upload = messages.find(message => message.func === "upload-copy");
        assert.ok(upload, "article clipping sends content for upload");
        assert.match(upload.data.excerpt, /^这是翻译后的第一段，包含 <-- 符号和链接 /);
        assert.doesNotMatch(upload.data.excerpt, /English|SHOULD_NOT_BE_CLIPPED/);

        const result = document.createElement("div");
        result.innerHTML = upload.data.dom;

        const mainParagraphs = Array.from(result.querySelectorAll("article > p"));
        assert.equal(mainParagraphs.length, 3);
        assert.match(mainParagraphs[0].textContent, /^这是翻译后的第一段，包含 <-- 符号和链接 /);
        assert.match(mainParagraphs[1].textContent, /^第二段：加粗内容与 emoji 😀。$/);
        assert.equal(mainParagraphs[2].textContent, "第一行第二行第三行。");
        assert.equal(mainParagraphs[2].querySelectorAll("br").length, 2);
        assert.equal(mainParagraphs[1].querySelector("strong")?.textContent, "加粗内容");
        assert.equal(
            result.querySelector('a[href="https://x.com/example/status/1234567890123456789"]')?.textContent,
            "x.com/example/status…",
        );

        assert.equal(result.querySelectorAll("hr").length, 1);
        assert.equal(result.querySelector("hr")?.nextElementSibling?.tagName, "H5");
        assert.equal(result.querySelector("h5")?.textContent, "评论（3）");
        assert.equal(result.querySelector("h5")?.previousElementSibling?.tagName, "HR");
        assert.ok(mainParagraphs[2].compareDocumentPosition(result.querySelector("hr")) & document.defaultView.Node.DOCUMENT_POSITION_FOLLOWING,
            "the divider appears below the main post and before the comments");
        assert.equal(result.querySelector("h2, h3, h4"), null, "the comments section uses the smaller heading levels");
        const headings = Array.from(result.querySelectorAll("h6"), heading => heading.textContent);
        assert.deepEqual(headings, [
            "Thariq · @thariq · 5月12日",
            "alex funk · @alexxfunk · 5月12日",
            "Shikhar · @xikhar · 5月12日",
        ]);
        const comments = Array.from(result.querySelectorAll("h5 ~ blockquote"));
        assert.equal(comments.length, 3, "each top-level reply gets its own quote block");

        const first = comments[0];
        assert.deepEqual(Array.from(first.querySelectorAll(":scope > p"), p => p.textContent), [
            "First reply paragraph, mentioning @example.",
            "Second reply paragraph after a blank line.",
        ]);
        assert.equal(first.querySelector('a[href="https://x.com/example"]')?.textContent, "@example");

        const second = comments[1];
        assert.match(second.textContent, /这是翻译后的评论第一段，包含重点。/);
        assert.match(second.textContent, /展开后的后半段。/);
        assert.doesNotMatch(second.textContent, /显示更多/);
        assert.ok(!second.textContent.includes("…"), "expanded replies are not marked as truncated");
        assert.equal(second.querySelector("button"), null);
        assert.equal(second.querySelector("strong")?.textContent, "重点");
        const photo = second.querySelector('img[src="https://pbs.twimg.com/media/COMMENT_PHOTO?format=jpg&name=large"]');
        assert.ok(photo, "reply photo is retained inside the comment");
        assert.equal(photo.getAttribute("alt"), "图像");
        assert.equal(photo.closest("a"), null, "media is embedded directly without a trailing raw link");
        const replyVideoLink = second.querySelector(
            'a[href="https://x.com/alexxfunk/status/2053882135367569897/video/1"]');
        assert.ok(replyVideoLink, "reply video is linked inside the comment");
        assert.equal(replyVideoLink.textContent, "https://x.com/alexxfunk/status/2053882135367569897/video/1");
        assert.equal(replyVideoLink.closest("p")?.parentElement, second);
        assert.equal(second.querySelector('img[src*="COMMENT_VIDEO"]'), null,
            "reply video uses its link instead of embedding the poster as an image");

        const third = comments[2];
        assert.equal(third.querySelector(":scope > p")?.textContent, "This is a reply that quotes another translated post.");
        const quoteLabel = third.querySelector(":scope > p strong");
        assert.equal(quoteLabel?.textContent, "引用帖子：Zain Shah · @zain · 4月23日");
        const quoted = third.querySelector("blockquote");
        assert.ok(quoted, "a quoted post inside a reply is nested in its own blockquote");
        assert.deepEqual(Array.from(quoted.querySelectorAll("p"), p => p.textContent), [
            "这是被引用的译文帖子第一段。",
            "第二段提到 @someone。",
        ]);

        for (const marker of excludedMarkers) {
            assert.doesNotMatch(result.textContent, new RegExp(marker), marker);
        }
        assert.ok(document.querySelector("h1.sr-only"), "the live accessibility heading is not edited");
        assert.ok(document.querySelector(".text-lead"), "the live visible post is not edited");
        assert.equal(showMore.isConnected, false, "truncated replies are expanded before cloning");
    });
}

test("truncated reply text is marked with an ellipsis and strips the show-more control", t => {
    const {window, document} = createContentDOM(t, fixture, {url: statusURL});
    const body = Array.from(document.querySelectorAll("article div.whitespace-pre-wrap"))
        .find(element => element.textContent.includes("这是翻译后的评论第一段"));
    assert.ok(body);
    const normalized = window.siyuanNormalizeXStatusText(body.cloneNode(true), document);
    assert.equal(normalized.textContent, "这是翻译后的评论第一段，包含重点。…");
    assert.equal(normalized.querySelector("button"), null);
});

test("long X replies are expanded in the live page before cloning", async t => {
    const {window, document} = createContentDOM(t, fixture, {url: statusURL});
    const showMore = wireShowMore(document);
    await window.siyuanExpandXStatusLongPosts(document, statusURL);
    assert.equal(showMore.isConnected, false);
    const body = Array.from(document.querySelectorAll("article div.whitespace-pre-wrap"))
        .find(element => element.textContent.includes("这是翻译后的评论第一段"));
    assert.match(body.textContent, /展开后的后半段。/);
});

test("short visible X posts are not rejected by Readability's length threshold", async t => {
    const shortFixture = fixture.replace(
        /<!-- VISIBLE_STATUS_TEXT_START -->[\s\S]*?<!-- VISIBLE_STATUS_TEXT_END -->/,
        '<div class="max-w-full text-lead whitespace-pre-wrap" dir="auto"><span>短帖。</span></div>',
    );
    const {window, document, messages} = createContentDOM(t, shortFixture, {url: statusURL});
    wireShowMore(document);
    await window.clipArticle(1);
    const upload = messages.find(message => message.func === "upload-copy");
    assert.ok(upload, "short X post clipping sends content for upload");
    assert.equal(upload.data.dom.includes("短帖。"), true);
    assert.equal(upload.data.dom.includes("展开后的后半段。"), true);
    for (const marker of excludedMarkers) {
        assert.doesNotMatch(upload.data.dom, new RegExp(marker), marker);
    }
});

test("edited posts whose timestamp links to the history page still clip as structured threads", async t => {
    const editedFixture = fixture.replace(
        `href="/example/status/${statusID}">0:20 · 2026年5月12日`,
        `href="/example/status/${statusID}/history">最后编辑于 15:19 · 2026年12月26日`,
    );
    assert.notEqual(editedFixture, fixture);
    const {window, document, messages} = createContentDOM(t, editedFixture, {url: statusURL});
    const showMore = wireShowMore(document);
    await window.clipArticle(1);
    const upload = messages.find(message => message.func === "upload-copy");
    assert.ok(upload, "edited X post clipping sends content for upload");

    const result = document.createElement("div");
    result.innerHTML = upload.data.dom;
    assert.equal(result.querySelectorAll("article > p").length, 3);
    assert.equal(result.querySelector("hr")?.nextElementSibling?.textContent, "评论（3）");
    assert.deepEqual(Array.from(result.querySelectorAll("h6"), heading => heading.textContent), [
        "Thariq · @thariq · 5月12日",
        "alex funk · @alexxfunk · 5月12日",
        "Shikhar · @xikhar · 5月12日",
    ]);
    assert.equal(result.querySelectorAll("h5 ~ blockquote").length, 3);
    assert.match(result.textContent, /展开后的后半段。/);
    assert.equal(showMore.isConnected, false);
    for (const marker of excludedMarkers) {
        assert.doesNotMatch(result.textContent, new RegExp(marker), marker);
    }

});

test("video overlay links keep one thread and insert the video links", async t => {
    const videoURL = `${statusURL}/video/1`;
    const posterURL = "https://pbs.twimg.com/amplify_video_thumb/MAIN_VIDEO?format=webp&name=medium";
    const videoMarkup = `<div class="main-video-attachment"><video poster="${posterURL.replace("&", "&amp;")}" ` +
        `src="blob:https://x.com/VIDEO_BLOB"></video></div>\n`;
    const fixtureWithVideo = fixture.replace(
        "                    <!-- VISIBLE_STATUS_TEXT_END -->\n",
        "                    <!-- VISIBLE_STATUS_TEXT_END -->\n                    " + videoMarkup,
    );
    const section = /<section aria-label="对话">[\s\S]*?<\/section>/.exec(fixtureWithVideo)?.[0];
    assert.ok(section);
    // 视频浮层把主栏标为 aria-hidden，并在右侧可见栏重新渲染时间线；右侧紧凑版本没有播放器。
    const sidebarSection = section.replace(videoMarkup, "");
    assert.notEqual(sidebarSection, section);
    const overlayFixture = fixtureWithVideo.replace(section,
        `<div aria-hidden="true">${section}</div><aside class="video-sidebar">${sidebarSection}</aside>`);
    const {window, document, messages} = createContentDOM(t, overlayFixture, {url: videoURL});
    assert.equal(window.siyuanFindXStatusReplies(document, statusID, videoURL).length, 3);
    const showMore = wireShowMore(document);
    await window.clipArticle(1);
    const upload = messages.find(message => message.func === "upload-copy");
    assert.ok(upload, "video overlay clipping sends content for upload");

    const result = document.createElement("div");
    result.innerHTML = upload.data.dom;
    const main = result.querySelector("article");
    assert.ok(main);
    const mainParagraphs = Array.from(main.querySelectorAll(":scope > p"));
    assert.equal(mainParagraphs.length, 4);
    assert.match(mainParagraphs[0].textContent, /^这是翻译后的第一段/);
    assert.equal(mainParagraphs[1].textContent, "第二段：加粗内容与 emoji 😀。");
    assert.equal(mainParagraphs[2].textContent, "第一行第二行第三行。");
    const videoLink = mainParagraphs[3].querySelector(`a[href="${videoURL}"]`);
    assert.ok(videoLink, "the main post inserts its canonical video link instead of an image");
    assert.equal(videoLink.textContent, videoURL);
    assert.equal(mainParagraphs[3].querySelector("img"), null, "the video poster is not embedded as an image");
    assert.equal(videoLink.closest("blockquote"), null, "the video link belongs to the main post, not a comment");
    assert.equal(mainParagraphs[2].compareDocumentPosition(videoLink) & window.Node.DOCUMENT_POSITION_FOLLOWING,
        window.Node.DOCUMENT_POSITION_FOLLOWING);
    assert.equal(videoLink.compareDocumentPosition(main.querySelector("hr")) & window.Node.DOCUMENT_POSITION_FOLLOWING,
        window.Node.DOCUMENT_POSITION_FOLLOWING);

    assert.equal(main.querySelector("hr")?.nextElementSibling?.textContent, "评论（3）");
    assert.deepEqual(Array.from(result.querySelectorAll("h6"), heading => heading.textContent), [
        "Thariq · @thariq · 5月12日",
        "alex funk · @alexxfunk · 5月12日",
        "Shikhar · @xikhar · 5月12日",
    ]);
    const videoComments = Array.from(result.querySelectorAll("h5 ~ blockquote"));
    assert.equal(videoComments.length, 3);
    assert.deepEqual(Array.from(videoComments[1].querySelectorAll(":scope > p > a"), link => link.href),
        ["https://x.com/alexxfunk/status/2053882135367569897/video/1"]);
    assert.equal(videoComments[1].querySelector("img").getAttribute("alt"), "图像",
        "the reply's ordinary photo is still embedded");
    assert.equal(result.querySelector('img[alt="视频缩略图"]'), null);
    assert.match(result.textContent, /展开后的后半段。/);
    assert.equal(showMore.isConnected, false);
    for (const marker of excludedMarkers) {
        assert.doesNotMatch(result.textContent, new RegExp(marker), marker);
    }

    // 两栏都可见时也不能把同一主帖或回复重复写入评论区，主帖的视频链接只插入一份。
    const repeatedFixture = fixtureWithVideo.replace(section, `${section}<aside class="video-sidebar">${section}</aside>`);
    const repeated = createContentDOM(t, repeatedFixture, {url: videoURL});
    const repeatedClone = repeated.document.cloneNode(true);
    assert.equal(repeated.window.siyuanPrepareXStatus(repeatedClone, videoURL), true);
    assert.equal(repeatedClone.querySelector("h5")?.textContent, "评论（3）");
    assert.equal(repeatedClone.querySelectorAll("h6").length, 3);
    assert.deepEqual(Array.from(repeatedClone.querySelectorAll("a"), link => link.getAttribute("href"))
        .filter(href => href.endsWith("/video/1")), [
        videoURL,
        "https://x.com/alexxfunk/status/2053882135367569897/video/1",
    ]);
    assert.equal(repeatedClone.querySelector('img[alt="视频缩略图"]'), null);
});

test("base status URLs insert the canonical video link instead of a poster image", async t => {
    const posterURL = "https://pbs.twimg.com/amplify_video_thumb/MAIN_VIDEO?format=webp&name=medium";
    const videoMarkup = `<div class="main-video-attachment"><video poster="${posterURL.replace("&", "&amp;")}" ` +
        `src="blob:https://x.com/VIDEO_BLOB"></video></div>\n`;
    const fixtureWithVideo = fixture.replace(
        "                    <!-- VISIBLE_STATUS_TEXT_END -->\n",
        "                    <!-- VISIBLE_STATUS_TEXT_END -->\n                    " + videoMarkup,
    );
    assert.notEqual(fixtureWithVideo, fixture);
    const {window, document, messages} = createContentDOM(t, fixtureWithVideo, {url: statusURL});
    wireShowMore(document);
    await window.clipArticle(1);
    const upload = messages.find(message => message.func === "upload-copy");
    assert.ok(upload, "base X status clipping sends content for upload");

    const result = document.createElement("div");
    result.innerHTML = upload.data.dom;
    const main = result.querySelector("article");
    const mainParagraphs = Array.from(main.querySelectorAll(":scope > p"));
    assert.equal(mainParagraphs.length, 4);
    const videoLink = mainParagraphs[3].querySelector(`a[href="${statusURL}/video/1"]`);
    assert.ok(videoLink, "clipping the base status URL still inserts the canonical video link");
    assert.equal(videoLink.textContent, `${statusURL}/video/1`);
    assert.equal(videoLink.closest("blockquote"), null);
    assert.equal(mainParagraphs[3].querySelector("img"), null, "the video poster is not clipped as an image");
    assert.equal(result.querySelector('img[alt="视频缩略图"]'), null);
    assert.equal(result.querySelector('img[src*="COMMENT_VIDEO"]'), null);
    assert.equal(result.querySelectorAll("hr").length, 1);
    assert.equal(result.querySelector("h5")?.textContent, "评论（3）");
});

for (const host of ["x.com", "www.x.com", "mobile.x.com"]) {
    test(`X text preparation recognizes ${host} status URLs`, t => {
        const {window, document} = createContentDOM(t, fixture, {url: statusURL});
        const clone = document.cloneNode(true);
        assert.equal(window.siyuanPrepareXStatus(clone, `https://${host}/example/status/${statusID}`), true);
        assert.match(clone.body.textContent, /这是翻译后的第一段/);
        assert.match(clone.body.textContent, /评论（3）/);
        assert.equal(clone.querySelectorAll("hr").length, 1);
        assert.equal(clone.querySelector("hr").nextElementSibling?.tagName, "H5");
        assert.equal(clone.querySelectorAll("h5").length, 1);
        assert.equal(clone.querySelectorAll("h6").length, 3);
        for (const marker of excludedMarkers) {
            assert.doesNotMatch(clone.body.textContent, new RegExp(marker), marker);
        }
        assert.match(clone.querySelector("h6 + blockquote").textContent, /First reply paragraph/);
    });
}

for (const sourceURL of [
    "https://example.com/example/status/" + statusID,
    "https://notx.com/example/status/" + statusID,
    "https://x.com.example.com/example/status/" + statusID,
    "https://twitter.com.example.org/example/status/" + statusID,
    "https://twitter.com/example/status/" + statusID,
    "https://www.twitter.com/example/status/" + statusID,
    "https://mobile.twitter.com/example/status/" + statusID,
    "https://x.com/example",
    "https://x.com/example/status/not-a-number",
    "https://x.com/example/status/2053872850101285000",
    "not a URL",
]) {
    test(`X text preparation leaves other pages unchanged: ${sourceURL}`, t => {
        const {window, document} = createContentDOM(t, fixture, {url: "https://example.com/"});
        const clone = document.cloneNode(true);
        const original = clone.documentElement.outerHTML;
        assert.equal(window.siyuanPrepareXStatus(clone, sourceURL), false);
        assert.equal(clone.documentElement.outerHTML, original);
    });
}

test("X-only reply expansion does not run on other hosts", async t => {
    for (const sourceURL of [
        "https://twitter.com/example/status/" + statusID,
        "https://example.com/example/status/" + statusID,
    ]) {
        const {window, document} = createContentDOM(t, fixture, {url: sourceURL});
        const showMore = wireShowMore(document);
        await window.siyuanExpandXStatusLongPosts(document, sourceURL);
        assert.equal(showMore.isConnected, true, sourceURL);
    }
});
