//! Shared bounded cursor pagination for GitHub GraphQL connections, and the
//! PR list cap every provider shares.

/// How many pull requests a PR list asks any provider for: a single request,
/// newest first, so the list shows the most recent PRs only, not every PR the
/// repository has ever had.
pub(super) const PR_LIST_LIMIT: usize = 50;

pub(super) struct CursorPage<T> {
    pub items: Vec<T>,
    pub has_more: bool,
    pub end_cursor: Option<String>,
}

pub(super) struct CursorPageCollection<T> {
    pub items: Vec<T>,
    pub truncated: bool,
}

pub(super) fn collect_cursor_pages<T, E>(
    max_pages: usize,
    mut fetch: impl FnMut(Option<&str>) -> Result<CursorPage<T>, E>,
) -> Result<CursorPageCollection<T>, E> {
    let mut items = Vec::new();
    let mut cursor: Option<String> = None;
    for _ in 0..max_pages {
        let page = fetch(cursor.as_deref())?;
        items.extend(page.items);
        if !page.has_more {
            return Ok(CursorPageCollection {
                items,
                truncated: false,
            });
        }
        let Some(next) = page.end_cursor else {
            return Ok(CursorPageCollection {
                items,
                truncated: true,
            });
        };
        cursor = Some(next);
    }
    Ok(CursorPageCollection {
        items,
        truncated: true,
    })
}
