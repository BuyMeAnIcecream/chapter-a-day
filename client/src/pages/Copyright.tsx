/**
 * Copyright page for the Bible text. API.Bible's terms (section 7.1) require a page
 * linked from the app with the translation's name, abbreviation, the copyright
 * holder and a link to their website.
 */
export const Copyright = () => (
  <div className="panel">
    <p>
      <a href="/">← Back to today's chapter</a>
    </p>
    <h1>Copyright</h1>

    <div className="card">
      <h2>New King James Version (NKJV)</h2>
      {/* Citation format from API.Bible's Minimum Acceptable Use Agreement */}
      <p>
        Scripture quotations marked NKJV are taken from the New King James
        Version®, Copyright © 1982 Thomas Nelson. Used by permission. All rights
        reserved. The NKJV text may not be quoted in any publication made
        available to the public by a Creative Commons license. The NKJV may not
        be translated into any other language. Website:{" "}
        <a href="https://www.thomasnelson.com" target="_blank" rel="noopener noreferrer">
          www.thomasnelson.com
        </a>
      </p>
      <p>
        The NKJV is published by{" "}
        <a href="https://www.thomasnelson.com" target="_blank" rel="noopener noreferrer">
          Thomas Nelson
        </a>
        , part of{" "}
        <a
          href="https://www.harpercollinschristian.com"
          target="_blank"
          rel="noopener noreferrer"
        >
          HarperCollins Christian Publishing
        </a>
        .
      </p>
      <p>
        The NKJV text on this site is provided by{" "}
        <a href="https://api.bible" target="_blank" rel="noopener noreferrer">
          API.Bible
        </a>
        .
      </p>
    </div>

    <div className="card">
      <h2>King James Version (KJV)</h2>
      <p>
        When the NKJV can't be loaded, this site shows the King James Version,
        which is in the public domain.
      </p>
    </div>
  </div>
);
