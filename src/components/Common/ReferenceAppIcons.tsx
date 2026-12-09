import React from 'react';

export type ReferenceAppId = 'evernote' | 'mendeley' | 'zotero';

interface ReferenceAppIconProps {
  app: ReferenceAppId;
  className?: string;
}

/**
 * Custom crisp SVG brand marks for Evernote, Mendeley, and Zotero.
 */
export const ReferenceAppIcon: React.FC<ReferenceAppIconProps> = ({
  app,
  className = 'w-4 h-4',
}) => {
  if (app === 'evernote') {
    // Signature Evernote green badge with iconic elephant head silhouette & folded ear
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        aria-hidden="true"
      >
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#00A82D" />
        {/* Elephant head silhouette */}
        <path
          d="M9.1 6.3L7.2 8.2H9.3V6.1L9.1 6.3ZM10.1 5.9V8.9C10.1 9.1 9.95 9.25 9.75 9.25H6.8C6.65 9.95 6.6 10.75 6.8 11.45C6.9 11.8 7.35 12.1 7.6 12.45C7.85 12.8 7.9 13.75 8.1 14.35C8.35 15.05 9.1 15.15 9.65 15.05C10.1 14.95 10.35 14.4 10.35 13.85C10.35 13.55 10.3 13.25 10.55 13.2C11.15 13.05 11.9 13.2 12.35 13.65C12.7 14 12.8 14.65 12.75 15.35C12.7 16.05 12.45 16.8 12.7 17.45C12.95 18.05 13.7 18.35 14.4 18.35C15.55 18.35 16.55 17.6 16.95 16.5C17.15 15.95 16.95 15.4 16.45 15.25C16.05 15.15 15.7 15.45 15.55 15.85C15.35 16.4 14.95 16.7 14.45 16.7C14.1 16.7 13.95 16.45 13.95 16.05C13.95 15.35 14.4 14.45 14.7 13.85C15.45 12.35 16.95 11.4 17.1 9.4C17.25 7.45 15.9 5.85 13.5 5.65C12.2 5.55 10.95 5.65 10.1 5.9Z"
          fill="#FFFFFF"
        />
        <circle cx="13.45" cy="9.9" r="0.72" fill="#00A82D" />
      </svg>
    );
  }

  if (app === 'mendeley') {
    // Signature Mendeley crimson mark: rounded arch M with interconnected node dots
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        aria-hidden="true"
      >
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#9D1620" />
        {/* Interconnected M-node research network */}
        <path
          d="M6.4 15.8C6.4 12.5 7.9 9.5 9.8 9.5C11.15 9.5 11.45 11.35 12 11.35C12.55 11.35 12.85 9.5 14.2 9.5C16.1 9.5 17.6 12.5 17.6 15.8"
          stroke="#FFFFFF"
          strokeWidth="2.05"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="6.4" cy="16.2" r="1.65" fill="#FFFFFF" />
        <circle cx="12" cy="14.5" r="1.55" fill="#FFFFFF" />
        <circle cx="17.6" cy="16.2" r="1.65" fill="#FFFFFF" />
        <circle cx="9.6" cy="8.1" r="1.2" fill="#FECDD3" />
        <circle cx="14.4" cy="8.1" r="1.2" fill="#FECDD3" />
      </svg>
    );
  }

  // Zotero: iconic crimson-red badge with crisp bold Z monogram
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M7.5 2.5H16.5L21.5 7.5V16.5L16.5 21.5H7.5L2.5 16.5V7.5L7.5 2.5Z"
        fill="#CC2936"
      />
      <path
        d="M7.3 7.2H16.7V9.45L10.35 15.2H16.8V17.4H7.2V15.15L13.55 9.4H7.3V7.2Z"
        fill="#FFFFFF"
      />
    </svg>
  );
};
