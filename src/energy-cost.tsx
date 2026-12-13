import { TYPE_NAMES } from "../shared/catalog";

export function EnergyCost({ cost }: { cost: string[] }) {
  const counts = new Map<string, number>();
  for (const type of cost) counts.set(type, (counts.get(type) ?? 0) + 1);
  const name = (type: string) => (type === "11" ? "无色" : TYPE_NAMES[type]);
  const label = cost.length
    ? `所需能量：${[...counts].map(([type, count]) => `${name(type)} ×${count}`).join("，")}`
    : "无需能量";
  return (
    <span className="attack-cost" aria-label={label}>
      {cost.length ? (
        <>
          <span className="cost-label" aria-hidden="true">
            需要
          </span>
          {[...counts].map(([type, count]) => (
            <span
              className={`cost-badge cost-type-${type}`}
              key={type}
              title={
                type === "11"
                  ? "无色费用：任意属性的能量都可以满足"
                  : `${name(type)}属性能量 ${count} 个`
              }
            >
              <i aria-hidden="true" />
              {name(type)} ×{count}
            </span>
          ))}
        </>
      ) : (
        <span className="cost-badge">无需能量</span>
      )}
    </span>
  );
}
