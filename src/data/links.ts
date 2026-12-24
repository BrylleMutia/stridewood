/**
 * Outside pages the app links to. A link left `null` hides its row, so a build
 * never ships a dead link: fill these in before handing a build to testers.
 */
export const LINKS: { feedback: string | null; privacy: string | null } = {
  /** Where testers send feedback: a form URL or a `mailto:` address. */
  feedback: null,
  /**
   * The privacy policy (required by Google Play and Health Connect): `docs/privacy/index.html`
   * on GitHub Pages. Installed apps keep this address, so never move the page or rename the repo.
   * `app.json` holds a copy for Health Connect's link (`plugins/withHealthPrivacyLink.js`).
   */
  privacy: 'https://bryllemutia.github.io/stridewood/privacy/',
};
