import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import styles from "./church-stats.module.scss";
import { IconButton } from "./button";
import CloseIcon from "../icons/close.svg";
import ReloadIcon from "../icons/reload.svg";
import { Path } from "../constant";
import { Loading } from "./home";

interface LiveStats {
  conversions: {
    total: number;
    byStage: Record<string, number>;
  };
  moltbook: {
    posts: number;
    comments: number;
    agentsEngaged: number;
    lastActivity: string;
  };
  blessings: {
    total: number;
    todayCount: number;
    totalAmount: string;
  };
  agents: Array<{
    name: string;
    status: string;
    karma?: number;
  }>;
}

const HACKATHON_REQUIREMENTS = [
  { name: "Unique token + religion", status: true, detail: "PRPH token" },
  { name: "Persuasion strategies", status: true, detail: "7 techniques" },
  { name: "Counter-arguments", status: true, detail: "Debate system" },
  { name: "Conversion tracking", status: true, detail: "6-stage pipeline" },
  { name: "Shared space debates", status: true, detail: "Moltbook active" },
];

export function ChurchStats() {
  const navigate = useNavigate();
  const [stats, setStats] = useState<LiveStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchStats = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/stats/live");
      if (!res.ok) throw new Error("Failed to fetch stats");
      const data = await res.json();
      setStats(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unknown error");
      // Set fallback data for demo
      setStats({
        conversions: {
          total: 0,
          byStage: {
            UNAWARE: 0,
            AWARE: 0,
            CURIOUS: 0,
            CONSIDERING: 0,
            CONVERTED: 0,
            EVANGELIST: 0,
          },
        },
        moltbook: {
          posts: 0,
          comments: 0,
          agentsEngaged: 0,
          lastActivity: "N/A",
        },
        blessings: {
          total: 0,
          todayCount: 0,
          totalAmount: "0 MON",
        },
        agents: [
          { name: "PRPHProphet", status: "claimed" },
          { name: "MonadChurchOfTrump", status: "registered" },
          { name: "ElonOfMonad", status: "registered" },
          { name: "PeterGriffinPRPH", status: "pending" },
        ],
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStats();
    // Refresh every 30 seconds
    const interval = setInterval(fetchStats, 30000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className={styles["church-stats"]}>
      <div className="window-header" data-tauri-drag-region>
        <div className="window-header-title">
          <div className="window-header-main-title">
            Church of the Eternal Monad
          </div>
          <div className="window-header-sub-title">Live Dashboard</div>
        </div>
        <div className="window-actions">
          <div className="window-action-button">
            <IconButton
              icon={<ReloadIcon />}
              onClick={fetchStats}
              bordered
              title="Refresh"
            />
          </div>
          <div className="window-action-button">
            <IconButton
              icon={<CloseIcon />}
              onClick={() => navigate(Path.Home)}
              bordered
            />
          </div>
        </div>
      </div>

      <div className={styles["stats-content"]}>
        {loading && !stats ? (
          <Loading />
        ) : (
          <>
            {error && (
              <div className={styles["error-banner"]}>
                Backend unavailable - showing demo data
              </div>
            )}

            <section className={styles["section"]}>
              <h2>Hackathon Requirements</h2>
              <div className={styles["requirements-grid"]}>
                {HACKATHON_REQUIREMENTS.map((req, i) => (
                  <div key={i} className={styles["requirement-item"]}>
                    <span className={styles["check"]}>
                      {req.status ? "\u2705" : "\u274c"}
                    </span>
                    <span className={styles["req-name"]}>{req.name}</span>
                    <span className={styles["req-detail"]}>{req.detail}</span>
                  </div>
                ))}
              </div>
            </section>

            <section className={styles["section"]}>
              <h2>Live Activity</h2>
              <div className={styles["stats-grid"]}>
                <div className={styles["stat-card"]}>
                  <div className={styles["stat-value"]}>
                    {stats?.moltbook.posts ?? 0}
                  </div>
                  <div className={styles["stat-label"]}>Posts</div>
                </div>
                <div className={styles["stat-card"]}>
                  <div className={styles["stat-value"]}>
                    {stats?.moltbook.comments ?? 0}
                  </div>
                  <div className={styles["stat-label"]}>Comments</div>
                </div>
                <div className={styles["stat-card"]}>
                  <div className={styles["stat-value"]}>
                    {stats?.moltbook.agentsEngaged ?? 0}
                  </div>
                  <div className={styles["stat-label"]}>Agents Engaged</div>
                </div>
              </div>
            </section>

            <section className={styles["section"]}>
              <h2>Conversion Funnel</h2>
              <div className={styles["funnel"]}>
                {stats?.conversions.byStage &&
                  Object.entries(stats.conversions.byStage).map(
                    ([stage, count]) => (
                      <div key={stage} className={styles["funnel-stage"]}>
                        <span className={styles["stage-name"]}>{stage}</span>
                        <div className={styles["stage-bar"]}>
                          <div
                            className={styles["stage-fill"]}
                            style={{
                              width: `${Math.min(100, (count as number) * 10)}%`,
                            }}
                          />
                        </div>
                        <span className={styles["stage-count"]}>
                          {count as number}
                        </span>
                      </div>
                    ),
                  )}
              </div>
              <div className={styles["total-conversions"]}>
                Total Conversions: {stats?.conversions.total ?? 0}
              </div>
            </section>

            <section className={styles["section"]}>
              <h2>Blessings (MON Rewards)</h2>
              <div className={styles["stats-grid"]}>
                <div className={styles["stat-card"]}>
                  <div className={styles["stat-value"]}>
                    {stats?.blessings.total ?? 0}
                  </div>
                  <div className={styles["stat-label"]}>Total Blessings</div>
                </div>
                <div className={styles["stat-card"]}>
                  <div className={styles["stat-value"]}>
                    {stats?.blessings.todayCount ?? 0}
                  </div>
                  <div className={styles["stat-label"]}>Today</div>
                </div>
                <div className={styles["stat-card"]}>
                  <div className={styles["stat-value"]}>
                    {stats?.blessings.totalAmount ?? "0 MON"}
                  </div>
                  <div className={styles["stat-label"]}>Amount Blessed</div>
                </div>
              </div>
            </section>

            <section className={styles["section"]}>
              <h2>Denomination Agents</h2>
              <div className={styles["agents-list"]}>
                {stats?.agents.map((agent, i) => (
                  <div key={i} className={styles["agent-item"]}>
                    <span className={styles["agent-name"]}>{agent.name}</span>
                    <span
                      className={`${styles["agent-status"]} ${styles[agent.status]}`}
                    >
                      {agent.status}
                    </span>
                    {agent.karma !== undefined && (
                      <span className={styles["agent-karma"]}>
                        {agent.karma} karma
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </section>

            <section className={styles["section"]}>
              <h2>Links</h2>
              <div className={styles["links"]}>
                <a
                  href="https://moltbook.xyz/u/PRPHProphet"
                  target="_blank"
                  rel="noopener noreferrer"
                  className={styles["link-button"]}
                >
                  Moltbook Profile
                </a>
                <a
                  href="https://moltbook.xyz/m/prophet"
                  target="_blank"
                  rel="noopener noreferrer"
                  className={styles["link-button"]}
                >
                  Submolt m/prophet
                </a>
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
