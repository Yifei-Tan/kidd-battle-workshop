import { useEffect, useRef } from "react";

export function GameManual({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    const previousFocus = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected)
        previousFocus.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="game-manual"
      aria-labelledby="manual-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <header className="manual-header">
        <div>
          <span className="eyebrow">kidd的对战工坊 · 新手指南</span>
          <h2 id="manual-title">玩法说明书</h2>
        </div>
        <button type="button" aria-label="关闭玩法说明书" onClick={onClose}>
          关闭 ×
        </button>
      </header>
      <div className="manual-body">
        <p className="manual-lead">
          选一套 60
          张预组，和朋友打一场双人对战。系统会校验操作、计算伤害并提示你完成选牌。
        </p>
        <section aria-labelledby="manual-start">
          <h3 id="manual-start">
            <span>01</span> 先和朋友坐上牌桌
          </h3>
          <ol>
            <li>
              两台电脑连接同一局域网。主机启动游戏后，朋友访问启动日志里显示的局域网地址。
            </li>
            <li>
              输入昵称并点击“创建房间”，把 6
              位房间码告诉朋友；朋友输入自己的昵称和房间码，点击“加入好友”。
            </li>
            <li>
              双方选择超梦 ex、快龙 ex
              、喷火驼、来悲粗茶、30周年太阳伊布／月亮伊布或大师战略猛雷鼓／多龙巴鲁托／赛富豪，或卡匣竹兰／多龙黑夜魔灵，点击“准备对战”。可以选择相同卡组。
            </li>
            <li>
              硬币动画揭晓先后攻选择权：正面对应房主，反面对应加入方。获选玩家选择“我要先攻”或“我要后攻”。
            </li>
          </ol>
          <p className="manual-tip">
            一台电脑模拟两名玩家：分别使用普通窗口和隐私窗口，或两个不同浏览器，让双方使用独立身份。
          </p>
        </section>
        <section aria-labelledby="manual-setup">
          <h3 id="manual-setup">
            <span>02</span> 布置你的场地
          </h3>
          <p>
            每人起手 7
            张。没有基础宝可梦时，系统会自动重抽；因对手重抽获得的额外抽牌，会在开局时提示选择张数。
          </p>
          <ol>
            <li>
              点击手牌中的基础宝可梦，在右侧选择“设为战斗宝可梦”。战斗场为空时，这个操作会优先显示。
            </li>
            <li>
              还可以将其他基础宝可梦“放入备战区”，最多放 5
              只。备战布置可以留空。
            </li>
            <li>
              双方点击“完成布场”后，系统设置各 6
              张奖赏卡并开始首回合。正式对战前，对手看不到你的布场卡牌。
            </li>
          </ol>
          <p className="manual-tip">
            放错了可以撤回：点击己方场上宝可梦“收回手牌”，或“全部收回手牌”。自己确认后，双方尚未开始对战时，可点“继续调整布场”。
          </p>
        </section>
        <section aria-labelledby="manual-turn">
          <h3 id="manual-turn">
            <span>03</span> 一个回合怎么打
          </h3>
          <div className="manual-turn-flow">
            <span>回合开始，自动抽 1 张</span>
            <b aria-hidden="true">→</b>
            <span>出牌、进化、附能与特性</span>
            <b aria-hidden="true">→</b>
            <span>攻击或结束回合</span>
          </div>
          <dl className="manual-actions">
            <div>
              <dt>出场与进化</dt>
              <dd>
                基础宝可梦可进入备战区。进化时，将对应进化卡放在场上的宝可梦上；自己的首个回合、本回合刚出场或已进化的宝可梦不能再进化。刚抽到的进化卡可以使用，只要场上目标满足条件。
              </dd>
            </div>
            <div>
              <dt>附着能量</dt>
              <dd>
                点击手牌能量，选择附着目标。每回合只能手动附能 1
                次；卡牌效果提供的额外附能另行计算。招式通常只要求身上有足够能量，使用后不自动弃能，除非卡面有说明。
              </dd>
            </div>
            <div>
              <dt>使用训练家</dt>
              <dd>
                点击训练家卡并选择“使用这张卡牌”。每回合最多 1
                张支援者；物品卡可使用多张。每只宝可梦最多附加 1 张道具。
              </dd>
            </div>
            <div>
              <dt>使用特性</dt>
              <dd>
                点击场上拥有特性的宝可梦，再选择对应操作。次数和条件以卡面为准，例如天然鸟的“以太感知”每只每回合一次，红莲铠骑的“送火”可重复使用。
              </dd>
            </div>
            <div>
              <dt>撤退</dt>
              <dd>
                点击“撤退”，选择弃掉足够能量来支付费用，再选择上场的备战宝可梦。通常每回合只能主动撤退一次；宝可梦交替等卡牌效果不占用这次撤退。
              </dd>
            </div>
            <div>
              <dt>攻击</dt>
              <dd>
                战斗宝可梦满足能量和状态要求时，点击右侧招式。系统自动结算伤害、弱点、抗性和硬币。攻击结算完成后结束回合；也可以直接点“结束回合”。
              </dd>
            </div>
          </dl>
          <p className="manual-tip">
            先攻玩家的第一个回合不能使用招式或支援者。等待选牌时，请先完成弹窗中的选择，再继续其他行动。
          </p>
        </section>
        <section aria-labelledby="manual-win">
          <h3 id="manual-win">
            <span>04</span> 怎样获得胜利
          </h3>
          <ul>
            <li>
              对手宝可梦累积伤害达到 HP 时昏厥。通常领取 1 张奖赏卡；宝可梦 ex
              昏厥通常领取 2 张，按弹窗选择领取。
            </li>
            <li>
              领取全部奖赏卡，或让对手场上没有任何宝可梦，可以获胜；对手回合开始时无牌可抽，也会判负。
            </li>
            <li>
              战斗宝可梦昏厥后，若备战区还有宝可梦，需要选择新的战斗宝可梦。
            </li>
          </ul>
          <p>
            特殊状态和回合间检查由系统结算。双方同时满足胜利条件时，由系统按规则比较；相同则进入
            1 张奖赏卡的骤死赛。
          </p>
        </section>
        <section aria-labelledby="manual-decks">
          <h3 id="manual-decks">
            <span>05</span> 十一套卡组的思路
          </h3>
          <div className="manual-decks">
            <article>
              <h4>竹兰的烈咬陆鲨 · 卡匣</h4>
              <p>
                按卡匣原牌表 #676611
                构筑。尖牙陆鲨用王者呼声检索竹兰的宝可梦，罗丝雷朵每只提供30点增伤；力量负重使竹兰的宝可梦最大HP增加70。螺旋俯冲可把手牌补至6张，龙之爆破造成260伤害后弃掉自身全部能量。
              </p>
            </article>
            <article>
              <h4>多龙巴鲁托 黑夜魔灵 · 卡匣</h4>
              <p>
                按卡匣原牌表 #710148
                构筑。幻影潜袭与摔角鹰人铺放伤害指示物，彷徨夜灵／黑夜魔灵用咒怨炸弹放置5／13个指示物，同时自身昏厥、让对手领取奖赏。含羞苞可封锁对手下一回合的物品。阻碍之塔暂停所有道具效果，包括力量负重和招式学习器。
              </p>
            </article>
            <article>
              <h4>猛雷鼓 ex · 大师</h4>
              <p>
                厄诡椪碧草面具ex用碧草之舞附草能量并抽牌，奥琳博士的气魄给古代宝可梦附能。极雷轰弃掉全场任意数量基本能量，每张造成70伤害。零之大空洞在己方有太晶宝可梦时将备战上限扩展至8只。
              </p>
            </article>
            <article>
              <h4>多龙巴鲁托 ex · 大师</h4>
              <p>
                多龙奇用侦察指令选择牌库上方卡牌，进化后用幻影潜袭造成200伤害并向备战区分配6个伤害指示物。愿增猿需要恶能量，夜光能量可以提供；与其他特殊能量一起附着时则只提供无色。招式学习器的进化可在后攻首回合使用，回合结束自动弃掉道具。
              </p>
            </article>
            <article>
              <h4>赛富豪 ex · 大师</h4>
              <p>
                嘉奖硬币和土龙节节抽牌，超级能量回收取回弃牌区能量，再用淘金潮弃掉手牌中的基本能量，每张造成50伤害。深钵镇从牌库铺放不拥有规则的基础宝可梦，暗码迷的解读可安排牌库最上方的2张卡。
              </p>
            </article>
            <article>
              <h4>来悲粗茶</h4>
              <p>
                用咒术水滴分配伤害指示物，泼洒热茶弃掉场上草能量打出最多210伤害。多边兽乙型的漏洞涡轮可回收能量，神奇糖果帮助快速进化。
              </p>
            </article>
            <article>
              <h4>太阳伊布 ex · 30周年</h4>
              <p>
                比克提尼呼朋引伴铺满备战区，樱花儿从牌库附能。日光打击按自己场上宝可梦数量造成伤害。
              </p>
            </article>
            <article>
              <h4>月亮伊布 ex · 30周年</h4>
              <p>
                捷拉奥拉的电气子弹先造成伤害，再用月光之爪追加伤害。备战区的索罗亚克能降低撤退费用。
              </p>
            </article>
            <article>
              <h4>超梦 ex</h4>
              <p>
                用天然鸟“以太感知”给备战宝可梦附超能量并抽牌。己方全场的超能量越多，超梦
                ex 的“光子强念”伤害越高。
              </p>
            </article>
            <article>
              <h4>快龙 ex</h4>
              <p>
                将迷你龙逐步进化成快龙
                ex，以“流星破坏”争取高伤害。留意硬币反面带来的下个己方回合招式限制，适时使用回复和交替。
              </p>
            </article>
            <article>
              <h4>喷火驼</h4>
              <p>
                用推理套装查看上方卡面并排序，配合天星队手下操控对手牌库上方。“喷火”弃掉双方各
                1 张牌，能量越多伤害越高；红莲铠骑“送火”可加速战斗宝可梦附能。
              </p>
            </article>
          </div>
        </section>
        <section aria-labelledby="manual-controls">
          <h3 id="manual-controls">
            <span>06</span> 常用操作与恢复
          </h3>
          <ul>
            <li>
              点击卡牌查看右侧详情与合法操作，点击详情中的卡图可放大；不需要拖拽。
            </li>
            <li>
              选牌弹窗里点击选项，再点“确认选择”。若允许选 0
              张，可以不选并确认；推理套装排序时按提示逐张选择。
            </li>
            <li>
              点击“弃牌区”可查看公开弃牌。对手手牌、牌库顺序和未领取奖赏卡保持隐藏。
            </li>
            <li>
              刷新或短暂断线后，会恢复当前场面和未完成的选择。保留浏览器中的会话信息，使用原浏览器回到游戏。
            </li>
            <li>
              一方掉线时暂停，保留座位 180
              秒；超时且对手在线时判掉线方负。双方掉线超过 10 分钟结束为未完成。
            </li>
            <li>
              需要退出当前对局时，可点击“认输”并确认；结算后双方点击“再来一局”，可重新选卡组和准备。
            </li>
          </ul>
        </section>
      </div>
      <div className="manual-footer">
        <small>按 Esc 或点击关闭返回首页</small>
        <button type="button" className="primary" onClick={onClose}>
          我明白了，开始对战
        </button>
      </div>
    </dialog>
  );
}
