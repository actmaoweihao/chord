import Link from "next/link"

import styles from "./page.module.css"

const CATS = [
  { key: "drum", label: "敲鼓小猫", src: "/start/cats/drum-cat.mp4", position: styles.catTopLeft },
  { key: "guitar", label: "弹吉他小猫", src: "/start/cats/guitar-cat.mp4", position: styles.catTopRight },
  { key: "piano", label: "弹钢琴小猫", src: "/start/cats/piano-cat.mp4", position: styles.catBottomLeft },
  { key: "sing", label: "唱歌小猫", src: "/start/cats/sing-cat.mp4", position: styles.catBottomRight },
]

const NOTES = [
  { key: "n1", symbol: "♪", position: styles.noteOne },
  { key: "n2", symbol: "♫", position: styles.noteTwo },
  { key: "n3", symbol: "♬", position: styles.noteThree },
  { key: "n4", symbol: "♪", position: styles.noteFour },
  { key: "n5", symbol: "♩", position: styles.noteFive },
  { key: "n6", symbol: "♫", position: styles.noteSix },
  { key: "n7", symbol: "♪", position: styles.noteSeven },
]

export default function StartPage() {
  return (
    <main className={styles.page}>
      <div className={styles.vignette} />

      <div className={styles.content}>
        <div className={styles.notes} aria-hidden="true">
          {NOTES.map((note) => (
            <span key={note.key} className={`${styles.note} ${note.position}`}>
              {note.symbol}
            </span>
          ))}
        </div>

        {CATS.map((cat) => (
          <figure key={cat.key} className={`${styles.catCard} ${cat.position}`}>
            <video
              className={styles.catVideo}
              src={cat.src}
              autoPlay
              loop
              muted
              playsInline
              preload="auto"
              aria-label={cat.label}
            />
          </figure>
        ))}

        <section className={styles.centerStack}>
          <div className={`${styles.paperButton} ${styles.brandButton}`}>One-Band</div>
          <Link href="/xiaobai-create" className={`${styles.paperButton} ${styles.actionButton}`}>
            编曲
          </Link>
          <Link href="/performance" className={`${styles.paperButton} ${styles.actionButton}`}>
            演奏
          </Link>
          <Link href="/drum-challenge?quick=keyboard" className={`${styles.paperButton} ${styles.actionButton}`}>
            闯关
          </Link>
        </section>

        <div className={styles.navRail} aria-hidden="true">
          <span className={styles.navDot} />
          <span className={styles.navDot} />
          <span className={styles.navDot} />
          <span className={styles.navDot} />
          <span className={styles.navDot} />
        </div>
      </div>
    </main>
  )
}
