import { useState } from 'react';
import { Film } from 'lucide-react';

interface PosterFrameProps {
  src?: string;
  alt: string;
  className?: string;
  priority?: boolean;
}

export function PosterFrame({ src, alt, className = '', priority = false }: PosterFrameProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#121216] border border-[#26262C] text-[#A3A3AB] p-4 text-center select-none ${className}`}
      >
        <Film className="w-8 h-8 mb-2 text-[#5B5B66]" strokeWidth={1.5} />
        <span className="text-xs font-medium leading-snug line-clamp-3 text-[#C8C8D0]">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      fetchPriority={priority ? 'high' : 'auto'}
      onError={() => setFailed(true)}
      className={`object-cover bg-[#121216] border border-[#26262C] ${className}`}
    />
  );
}
