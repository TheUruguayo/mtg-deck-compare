import { useState } from "react";
import type { ScryfallCard } from "../types";
import { normalizeName } from "../lib/normalize";

interface CardTileProps {
  name: string;
  meta: Map<string, ScryfallCard>;
}

/**
 * A single card tile. Shows the Scryfall image when available, otherwise a
 * graceful text fallback. Hover shows the full card name. If the image fails
 * to load (dead link, offline, blocked), we fall back to the text tile too.
 */
export function CardTile({ name, meta }: CardTileProps) {
  const card = meta.get(normalizeName(name));
  const [imgFailed, setImgFailed] = useState(false);
  const imageUrl = imgFailed ? undefined : card?.imageUrl;

  return (
    <figure className="card-tile" title={name}>
      {imageUrl ? (
        <img
          className="card-tile__img"
          src={imageUrl}
          alt={name}
          loading="lazy"
          draggable={false}
          onError={() => setImgFailed(true)}
        />
      ) : (
        <div className="card-tile__fallback">
          <span className="card-tile__fallback-name">{name}</span>
          {card?.typeLine && (
            <span className="card-tile__fallback-type">{card.typeLine}</span>
          )}
        </div>
      )}
    </figure>
  );
}
