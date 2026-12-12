import React from 'react';
import type { PopupPageKey } from './index';

type NavigationIconName = PopupPageKey | 'search';

const artwork: Record<NavigationIconName, React.ReactNode> = {
  tabOverview: (
    <>
      <path d="M7.5 5.25A2.5 2.5 0 0 1 10 2.75h8.25a2.5 2.5 0 0 1 2.5 2.5V13a2.5 2.5 0 0 1-1 2" />
      <rect className="navigation-icon-tone" x="3.25" y="7.25" width="14.5" height="13.5" rx="2.5" />
      <path d="M3.25 11.75h14.5M6.75 16.25h5" />
      <path d="M6.5 9.5h1.25" />
    </>
  ),
  bookmarks: (
    <>
      <path
        className="navigation-icon-tone"
        d="M6.25 3.75h11.5a1.75 1.75 0 0 1 1.75 1.75v15.25l-7.5-4.5-7.5 4.5V5.5a1.75 1.75 0 0 1 1.75-1.75Z"
      />
      <path d="M9.25 8.5h5.5" />
    </>
  ),
  rules: (
    <>
      <path d="M12 10.25v2.25M6.5 15v-1.25A1.25 1.25 0 0 1 7.75 12.5h8.5a1.25 1.25 0 0 1 1.25 1.25V15" />
      <rect className="navigation-icon-tone" x="9" y="3" width="6" height="6" rx="1.5" transform="rotate(45 12 6)" />
      <rect className="navigation-icon-tone" x="3.25" y="15" width="6.5" height="5.75" rx="1.75" />
      <rect className="navigation-icon-tone" x="14.25" y="15" width="6.5" height="5.75" rx="1.75" />
    </>
  ),
  setting: (
    <>
      <path d="M3.5 6h3.25m4.5 0h9.25M3.5 12h10.25m4.5 0h2.25M3.5 18h2.25m4.5 0H20.5" />
      <circle className="navigation-icon-tone" cx="9" cy="6" r="2.25" />
      <circle className="navigation-icon-tone" cx="16" cy="12" r="2.25" />
      <circle className="navigation-icon-tone" cx="8" cy="18" r="2.25" />
    </>
  ),
  logs: (
    <>
      <rect className="navigation-icon-tone" x="4" y="3.25" width="16" height="17.5" rx="3" />
      <path d="M11 7.75h5M11 12h5M11 16.25h3" />
      <g fill="currentColor" stroke="none">
        <circle cx="7.75" cy="7.75" r="0.9" />
        <circle cx="7.75" cy="12" r="0.9" />
        <circle cx="7.75" cy="16.25" r="0.9" />
      </g>
    </>
  ),
  about: (
    <>
      <rect className="navigation-icon-tone" x="3.25" y="3.25" width="17.5" height="17.5" rx="6" />
      <path d="M12 11v5.25" />
      <circle cx="12" cy="7.75" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  search: (
    <>
      <circle className="navigation-icon-tone" cx="10.75" cy="10.75" r="6.75" />
      <path d="m15.75 15.75 5 5" />
    </>
  ),
};

/** Shared 24px grid; colors and soft fills follow the surrounding navigation state. */
const NavigationIcon: React.FC<{ name: NavigationIconName }> = ({ name }) => (
  <svg
    className="navigation-icon"
    xmlns="http://www.w3.org/2000/svg"
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.75"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    {artwork[name]}
  </svg>
);

export default NavigationIcon;
