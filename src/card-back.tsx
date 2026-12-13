import { useState } from "react";

export function CardBack() {
  const [failed, setFailed] = useState(false);
  return (
    <span className="card-back" aria-hidden="true">
      {failed ? (
        <span className="card-back-fallback">牌背</span>
      ) : (
        <img
          src="/backs/ptcg-standard.jpg"
          alt=""
          draggable={false}
          onError={() => setFailed(true)}
        />
      )}
    </span>
  );
}
