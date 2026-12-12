import Link from "next/link";
import { focusClass } from "./account-ui";

const sharedProviders = {
  google: {
    name: "Google",
    className: "bg-[#efefef]",
    icon: (
      <svg aria-hidden="true" className="size-4" viewBox="0 0 48 48">
        <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z" />
        <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.25 5.48-4.76 7.18l7.73 6C44.42 38.03 46.98 31.84 46.98 24.55Z" />
        <path fill="#FBBC05" d="M10.53 28.59A14.42 14.42 0 0 1 9.75 24c0-1.59.28-3.13.77-4.59l-7.98-6.19a24.03 24.03 0 0 0 0 21.56l7.99-6.19Z" />
        <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.91-5.8l-7.73-6c-2.15 1.45-4.92 2.3-8.18 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.5 42.62 14.62 48 24 48Z" />
      </svg>
    ),
  },
  apple: {
    name: "Apple",
    className: "bg-black text-white",
    icon: (
      <svg aria-hidden="true" className="size-[1.125rem]" viewBox="0 0 24 24" fill="currentColor">
        <path d="M18.7 12.4c0-1.8.9-3.2 2.5-4.2-.9-1.3-2.3-2-4.1-2.1-1.7-.1-3.6 1-4.3 1-.8 0-2.4-1-3.8-1C6.1 6.2 3 8.4 3 12.8c0 1.3.2 2.7.7 4 .6 1.7 2.7 5.7 4.9 5.6 1.1 0 1.9-.8 3.5-.8s2.3.8 3.6.8c2.2 0 4.1-3.7 4.7-5.5-3-1.4-2.7-4.4-2.7-4.5h1ZM16 4.4c1.3-1.5 1.2-2.9 1.2-3.4-1.2.1-2.7.8-3.5 1.8-.9.9-1.4 2-1.3 3.3 1.3.1 2.6-.6 3.6-1.7Z" />
      </svg>
    ),
  },
  microsoft: {
    name: "Microsoft",
    className: "bg-[#2d2d2d] text-white",
    icon: (
      <svg aria-hidden="true" className="size-4" viewBox="0 0 16 16">
        <path fill="#F25022" d="M.5.5h7v7h-7z" />
        <path fill="#7FBA00" d="M8.5.5h7v7h-7z" />
        <path fill="#00A4EF" d="M.5 8.5h7v7h-7z" />
        <path fill="#FFB900" d="M8.5 8.5h7v7h-7z" />
      </svg>
    ),
  },
};

const quickSignInProviders = [
  sharedProviders.google,
  sharedProviders.apple,
  sharedProviders.microsoft,
];

export function QuickAccountOptions({ action = "Sign in", onStatus, onGoogleAuth, googlePending }: {
  action?: "Sign in" | "Sign up";
  onStatus: (message: string) => void;
  onGoogleAuth?: () => void;
  googlePending?: boolean;
}) {
  const optionClass = `grid h-11 cursor-pointer place-items-center rounded-md hover:opacity-80 ${focusClass}`;

  return (
    <div role="group" aria-label={action === "Sign in" ? "Other sign-in methods" : "Other sign-up options"} className="mt-[1.375rem] grid grid-cols-4 gap-2">
      {quickSignInProviders.map(({ name, className, icon }) => (
        <button key={name} type="button" aria-label={`${action} with ${name}`} disabled={name === "Google" && Boolean(googlePending)} aria-busy={name === "Google" && googlePending ? true : undefined} onClick={name === "Google" && onGoogleAuth ? onGoogleAuth : () => onStatus(`${name} ${action.toLowerCase().replace(" ", "-")} is not available yet.`)} className={`${optionClass} ${className}`}>
          {icon}
        </button>
      ))}
      <Link href={action === "Sign up" ? "/sign-up/more-options" : "/sign-in/more-options"} aria-label={action === "Sign up" ? "More sign-up options" : "More sign-in options"} className={`${optionClass} border border-[#dedede]`}>
        <svg aria-hidden="true" className="size-4" viewBox="0 0 16 16" fill="currentColor">
          <circle cx="2.5" cy="8" r="1.5" />
          <circle cx="8" cy="8" r="1.5" />
          <circle cx="13.5" cy="8" r="1.5" />
        </svg>
      </Link>
    </div>
  );
}

export const moreSignInProviders = [
  {
    name: "Facebook",
    className: "bg-[#006fe8] text-white",
    icon: (
      <svg aria-hidden="true" className="size-4" viewBox="0 0 24 24" fill="currentColor">
        <path d="M24 12a12 12 0 1 0-13.9 11.9v-8.4H7.1V12h3V9.4c0-3 1.8-4.7 4.5-4.7 1.3 0 2.6.2 2.6.2v3h-1.5c-1.5 0-2 .9-2 1.9V12H17l-.5 3.5h-2.8v8.4A12 12 0 0 0 24 12Z" />
      </svg>
    ),
  },
  {
    name: "LinkedIn",
    className: "bg-[#0068bf] text-white",
    icon: (
      <svg aria-hidden="true" className="size-4" viewBox="0 0 24 24" fill="currentColor">
        <path fillRule="evenodd" d="M3 1h18a2 2 0 0 1 2 2v18a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2Zm3.3 7.5a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.4Zm1.5 1.6h-3v9.1h3v-9.1Zm2 0h2.9v1.2c.5-.9 1.5-1.5 2.8-1.5 3 0 3.7 1.9 3.7 4.4v5h-3v-4.5c0-1-.1-2.3-1.6-2.3-1.6 0-1.8 1.2-1.8 2.3v4.5h-3v-9.1Z" />
      </svg>
    ),
  },
  sharedProviders.apple,
  {
    name: "X",
    className: "bg-black text-white",
    icon: (
      <svg aria-hidden="true" className="size-4" viewBox="0 0 24 24" fill="currentColor">
        <path d="M18.9 1.2h3.7l-8.1 9.2L24 22.8h-7.4l-5.8-7.6-6.7 7.6H.4l8.7-10L0 1.2h7.6l5.2 6.9 6.1-6.9Zm-1.3 19.4h2L6.5 3.3H4.4l13.2 17.3Z" />
      </svg>
    ),
  },
  {
    name: "GitHub",
    className: "bg-[#22282f] text-white",
    icon: (
      <svg aria-hidden="true" className="size-4" viewBox="0 0 24 24" fill="currentColor">
        <path d="M12 0a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2.2c-3.3.7-4-1.4-4-1.4-.5-1.4-1.3-1.8-1.3-1.8-1.1-.8.1-.8.1-.8 1.2.1 1.8 1.2 1.8 1.2 1.1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.8-1.6-2.7-.3-5.5-1.3-5.5-5.9 0-1.3.5-2.4 1.2-3.2-.1-.3-.5-1.5.1-3.2 0 0 1-.3 3.3 1.2a11.4 11.4 0 0 1 6 0c2.3-1.5 3.3-1.2 3.3-1.2.6 1.7.2 2.9.1 3.2.8.8 1.2 1.9 1.2 3.2 0 4.6-2.8 5.6-5.5 5.9.4.4.8 1.1.8 2.2v3.4c0 .3.2.7.8.6A12 12 0 0 0 12 0Z" />
      </svg>
    ),
  },
  {
    name: "ChatGPT",
    className: "border border-[#dedede] bg-white text-[#1f1f1f]",
    icon: (
      <svg aria-hidden="true" className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <defs>
          <path id="chatgpt-loop" d="M12 2.3a5.1 5.1 0 0 0-6.7 4.8v4.4l4.1 2.4v-5l6.3-3.6" />
        </defs>
        <use href="#chatgpt-loop" />
        <use href="#chatgpt-loop" transform="rotate(60 12 12)" />
        <use href="#chatgpt-loop" transform="rotate(120 12 12)" />
        <use href="#chatgpt-loop" transform="rotate(180 12 12)" />
        <use href="#chatgpt-loop" transform="rotate(240 12 12)" />
        <use href="#chatgpt-loop" transform="rotate(300 12 12)" />
      </svg>
    ),
  },
  sharedProviders.google,
  sharedProviders.microsoft,
];
