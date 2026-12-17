export type Crumb = { name: string; path: string };

/** Home › John › John 3: the last crumb is the page itself (the server renders the same) */
export const Breadcrumbs = ({ crumbs }: { crumbs: Crumb[] }) => (
  <nav className="breadcrumbs" aria-label="Breadcrumb">
    <ol>
      {crumbs.map((crumb, index) =>
        index === crumbs.length - 1 ? (
          <li key={crumb.path} aria-current="page">
            {crumb.name}
          </li>
        ) : (
          <li key={crumb.path}>
            <a href={crumb.path}>{crumb.name}</a>
          </li>
        )
      )}
    </ol>
  </nav>
);
