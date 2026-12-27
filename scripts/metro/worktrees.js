/**
 * A Metro `blockList` pattern for the agent worktrees of the checkout at `root`.
 *
 * They are full checkouts, many with their own node_modules: scanning and
 * watching them kept Metro from starting (#336). The pattern is anchored to
 * `root`, because a Metro started inside a worktree has `.claude/worktrees` in
 * the path of every file it serves. It takes both separators: on Windows
 * Metro's scanner tests `\` paths and its watcher `/` paths.
 */
function worktreesPattern(root) {
  const folder = [...root.split(/[\\/]/), '.claude', 'worktrees']
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('[\\\\/]');
  return new RegExp(`^${folder}(?:$|[\\\\/])`);
}

module.exports = { worktreesPattern };
