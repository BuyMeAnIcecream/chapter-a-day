# Search & tracking

What the code does, and the one-time setup steps that happen outside the repo.

## What's in the code

- **`client/public/robots.txt`** lets search engines crawl everything and points them at `https://chapteraday.io/sitemap.xml`, which the server generates with `/books`, every book page (`/john`) and every chapter page (`/john/3`). It blocks AI *training* crawlers (GPTBot, Google-Extended, ClaudeBot, CCBot, Applebot-Extended, Meta-ExternalAgent, Bytespider), because they copy the text into model training and send no readers back, and the NKJV is Thomas Nelson's copyright, shown under API.Bible's licence. It allows AI *search and answer* crawlers (OAI-SearchBot, ChatGPT-User, Claude-SearchBot, Claude-User, PerplexityBot, Perplexity-User), because they cite the page and link to it. Blocking Google-Extended does not affect Google Search or AI Overviews, but Google uses the same token for grounding answers in Gemini apps, so Gemini won't cite these pages and gemini.google.com referrals will stay low. Remove `Google-Extended` from the blocked group if Gemini citations matter more than keeping the text out of Gemini training. robots.txt is a request, not a lock: a crawler that ignores it can only be stopped at Cloudflare.
- **Google Analytics 4** loads only when `VITE_GA_MEASUREMENT_ID` is set when the client is built (`client/vite.config.ts`). On Railway it has to be a variable of the client service, available at build time. Without it, every event call does nothing.
- **GA4 events** sent by `trackEvent` in `client/src/utils/analytics.ts`:

  | Event | When | Parameters |
  |---|---|---|
  | `select_translation` | The reader switches between NKJV and KJV | `translation` |
  | `post_comment` | A comment is posted | `chapter` (e.g. `John 3`) |
  | `post_reply` | A reply is posted | `chapter` |
  | `reply_to_regular` | A reader's reply to one of The Regulars is posted | `chapter`, `character` (e.g. `priya`), `open_question` (whether it answers the day's question) |
  | `sign_up` | An account is created | `method: password` |
  | `login` | The reader logs in | `method: password` |
  | `chapter_link_click` | A click on previous/next/today on a chapter page, on today's chapter title, or on "Browse all books" | `link_type` (`previous`, `next`, `today`, `chapter_title`, `books`), `destination` (the path) |

  `sign_up` and `login` are GA4's recommended names, so they appear in its standard reports.

## Setup steps (done by hand)

### 1. Google Search Console

1. In [Search Console](https://search.google.com/search-console), **Add property → Domain**, enter `chapteraday.io`.
2. Copy the `google-site-verification=…` TXT record it shows.
3. In Cloudflare, **chapteraday.io → DNS → Records → Add record**: type `TXT`, name `@`, content the value you copied. Save, then click **Verify** in Search Console. DNS can take a few minutes. If Search Console offers to set the record up through Cloudflare for you, that works too.
4. **Sitemaps**: submit `https://chapteraday.io/sitemap.xml`. It should report 289 pages as discovered: the home page, `/books`, the 27 book pages and the 260 chapters.
5. **URL Inspection**: inspect a chapter page such as `https://chapteraday.io/john/3`, then **Test live URL → View tested page**. The HTML should contain the chapter's title and text (nginx renders it on the server). Then **Request indexing**. To check the structured data, paste a chapter page that has comments into Google's [Rich Results Test](https://search.google.com/test/rich-results): it should find the breadcrumbs, and the comments as `Comment` items nested inside the `WebPage`, each reply inside the comment it answers.

### 2. Bing Webmaster Tools

1. Sign in at [Bing Webmaster Tools](https://www.bing.com/webmasters).
2. Choose **Import from Google Search Console**, allow access, and import `chapteraday.io`. This brings the verified site and its sitemap across, no second DNS record needed.

Bing's index also feeds DuckDuckGo and Microsoft Copilot.

### 3. Link GA4 to Search Console

1. GA4 **Admin → Product links → Search Console links → Link**.
2. Pick the `chapteraday.io` Search Console property, then the web data stream, and submit.
3. In **Reports → Library**, publish the **Search Console** collection so the Queries and Google organic search traffic reports appear in the menu.

### 4. GA4: register the event parameters

GA4 only shows custom parameters in reports once they're registered. **Admin → Data display → Custom definitions → Create custom dimension**, scope **Event**, for each of `translation`, `link_type`, `destination`, `chapter`, `character` and `open_question`. Optionally mark `sign_up` and `post_comment` as key events (**Admin → Data display → Events**).

### 5. GA4: a segment for AI referrals

1. **Explore → Free form**, then **Segments → + → Session segment**.
2. Condition: **Session source** *matches regex*
   `chatgpt\.com|perplexity\.ai|gemini\.google\.com|copilot\.microsoft\.com`
3. Name it `AI referrals` and apply it. Add more sources to the regex as new assistants send traffic.

To see AI traffic in the standard Acquisition reports instead, add the same rule as a new channel in a custom channel group (**Admin → Data display → Channel groups**), placed above Referral.

### 6. Cloudflare AI Crawl Control

In Cloudflare, **chapteraday.io → AI Crawl Control → Crawlers**, check that none of the crawlers robots.txt allows is blocked: OAI-SearchBot, ChatGPT-User, Claude-SearchBot, Claude-User, PerplexityBot, Perplexity-User, and of course Googlebot and Bingbot. Also check that:

- the **Block AI bots** setting (Security → Bots) is off, or limited to the training crawlers;
- Cloudflare's **managed robots.txt** is off, so it doesn't replace or add to the repo's `robots.txt`. `https://chapteraday.io/robots.txt` should match `client/public/robots.txt` exactly.

Blocking the training crawlers here as well is optional: it enforces what robots.txt only asks for.
