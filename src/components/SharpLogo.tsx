import React from 'react';

interface SharpLogoProps {
  size?: 'sm' | 'md' | 'lg';
  customLogoUrl?: string;
}

export const SharpLogo: React.FC<SharpLogoProps> = ({ size = 'md', customLogoUrl }) => {
  const dimClass =
    size === 'sm' ? 'w-8 h-8' : size === 'lg' ? 'w-11 h-11' : 'w-9 h-9';

  if (customLogoUrl) {
    return (
      <img
        src={customLogoUrl}
        alt="Sharp Pest Control Services logo"
        referrerPolicy="no-referrer"
        className={`${dimClass} rounded-xl object-contain bg-white p-0.5 shrink-0 border border-[#DCE3EC] dark:border-[#1E3A63]`}
      />
    );
  }

  return (
    <div
      className={`${dimClass} rounded-xl bg-gradient-to-br from-[#164B91] via-[#0E356B] to-[#071426] border border-[#3478F6]/35 flex items-center justify-center shrink-0 shadow-sm`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 36 36"
        className="w-6 h-6"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          d="M18 3.2L6.4 8V17.4C6.4 24.7 11.4 31 18 32.9C24.6 31 29.6 24.7 29.6 17.4V8L18 3.2Z"
          fill="#071426"
          fillOpacity="0.88"
          stroke="#DCE3EC"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <path
          d="M18 6.4L9.2 10.1V17.2C9.2 22.8 13 27.7 18 29.3C23 27.7 26.8 22.8 26.8 17.2V10.1L18 6.4Z"
          stroke="#3478F6"
          strokeOpacity="0.45"
          strokeWidth="1"
          strokeLinejoin="round"
        />
        <path
          d="M12.3 18.2L16.1 22L23.9 13.9"
          stroke="#00B887"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
};
