import { randomInt, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { assessPacking, demoActivityId } from "../public/packing-rules.js";
import { activeStatus, demoConfig, localDay, DomainError } from "./config.mjs";

const tables = [
  "CREATE TABLE IF NOT EXISTS activities (id TEXT PRIMARY KEY, config TEXT NOT NULL, version INTEGER NOT NULL, total INTEGER NOT NULL DEFAULT 0, users INTEGER NOT NULL DEFAULT 0)",
  "CREATE TABLE IF NOT EXISTS current_activity (slot INTEGER PRIMARY KEY CHECK (slot = 1), activity_id TEXT NOT NULL REFERENCES activities(id))",
  "CREATE TABLE IF NOT EXISTS versions (activity_id TEXT NOT NULL REFERENCES activities(id) ON DELETE CASCADE, version INTEGER NOT NULL, config TEXT NOT NULL, reason TEXT NOT NULL, saved_at TEXT NOT NULL, PRIMARY KEY(activity_id, version))",
  "CREATE TABLE IF NOT EXISTS inventory (activity_id TEXT NOT NULL REFERENCES activities(id) ON DELETE CASCADE, prize_id TEXT NOT NULL, issued INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(activity_id, prize_id))",
  "CREATE TABLE IF NOT EXISTS draws (id INTEGER PRIMARY KEY, activity_id TEXT NOT NULL REFERENCES activities(id) ON DELETE CASCADE, user_id TEXT NOT NULL, request_id TEXT, period TEXT NOT NULL, prize_id TEXT, response TEXT NOT NULL, version INTEGER NOT NULL, drawn_at TEXT NOT NULL, UNIQUE(activity_id, user_id, request_id))",
  "CREATE INDEX IF NOT EXISTS draws_user ON draws(activity_id, user_id, id DESC)",
  "CREATE TABLE IF NOT EXISTS share_claims (activity_id TEXT NOT NULL REFERENCES activities(id) ON DELETE CASCADE, user_id TEXT NOT NULL, chances INTEGER NOT NULL, PRIMARY KEY(activity_id, user_id))"
];

function missing() {
  return new DomainError(404, "activity_not_found", "找不到该活动。");
}

function duplicate() {
  return new DomainError(409, "version_conflict", "活动已经更新，请以最新版本重新预览。");
}

function closed(config) {
  if (config.gameplay === "style_duo") {
    throw new DomainError(410, "activity_retired", "原穿搭活动已下线。");
  }
  const state = activeStatus(config);
  if (state !== "open") {
    throw new DomainError(403, state === "upcoming" ? "not_started" : "ended",
      state === "upcoming" ? "活动尚未开始。" : "活动已经结束。");
  }
}

export class ActivityStore {
  constructor(path) {
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000");
    for (const statement of tables) this.db.exec(statement);
    this.sql = Object.fromEntries(Object.entries({
      getActivity: "SELECT * FROM activities WHERE id = ?",
      getDefault: "SELECT activities.* FROM activities JOIN current_activity ON activity_id = activities.id WHERE slot = 1",
      allActivities: "SELECT id, config, version FROM activities ORDER BY rowid DESC",
      latestAvailable: "SELECT id FROM activities WHERE json_extract(config, '$.gameplay') <> 'style_duo' ORDER BY rowid DESC LIMIT 1",
      activate: "INSERT INTO current_activity VALUES (1, ?) ON CONFLICT(slot) DO UPDATE SET activity_id = excluded.activity_id",
      clearCurrent: "DELETE FROM current_activity WHERE activity_id = ?",
      addActivity: "INSERT INTO activities (id, config, version) VALUES (?, ?, 1)",
      editActivity: "UPDATE activities SET config = ?, version = ? WHERE id = ?",
      deleteActivity: "DELETE FROM activities WHERE id = ?",
      saveVersion: "INSERT INTO versions VALUES (?, ?, ?, ?, ?)",
      history: "SELECT version, reason, saved_at FROM versions WHERE activity_id = ? ORDER BY version DESC LIMIT 40",
      oldVersion: "SELECT config FROM versions WHERE activity_id = ? AND version = ?",
      inventory: "SELECT prize_id, issued FROM inventory WHERE activity_id = ?",
      ensureTier: "INSERT OR IGNORE INTO inventory (activity_id, prize_id) VALUES (?, ?)",
      deleteTier: "DELETE FROM inventory WHERE activity_id = ? AND prize_id = ?",
      issue: "UPDATE inventory SET issued = issued + 1 WHERE activity_id = ? AND prize_id = ? AND issued < ?",
      replay: "SELECT response FROM draws WHERE activity_id = ? AND user_id = ? AND request_id = ?",
      counts: "SELECT COUNT(*) AS total, COUNT(prize_id) AS wins, COALESCE(SUM(period = ?), 0) AS used FROM draws WHERE activity_id = ? AND user_id = ?",
      recent: "SELECT response, drawn_at, version FROM draws WHERE activity_id = ? AND user_id = ? ORDER BY id DESC LIMIT 20",
      remember: "INSERT INTO draws (activity_id, user_id, request_id, period, prize_id, response, version, drawn_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      tally: "UPDATE activities SET total = total + 1, users = users + ? WHERE id = ?",
      claim: "INSERT OR IGNORE INTO share_claims VALUES (?, ?, ?)",
      bonus: "SELECT chances FROM share_claims WHERE activity_id = ? AND user_id = ?"
    }).map(([name, statement]) => [name, this.db.prepare(statement)]));
    this.atomic(() => {
      if (this.db.prepare("PRAGMA user_version").get().user_version !== 0) return;
      if (!this.sql.getActivity.get(demoActivityId)) this.writeNew(demoConfig(), "初始演示活动");
      this.db.exec("PRAGMA user_version = 1");
    });
  }

  atomic(work) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  row(id) {
    const row = id ? this.sql.getActivity.get(id) : this.sql.getDefault.get();
    if (!row) throw missing();
    return row;
  }

  decoded(row) {
    const config = JSON.parse(row.config);
    return { config, version: row.version, status: activeStatus(config) };
  }

  get(id) {
    return this.decoded(this.row(id));
  }

  list() {
    const current = this.sql.getDefault.get()?.id;
    return this.sql.allActivities.all().map(row => ({
      ...this.decoded(row), current: row.id === current
    }));
  }

  versions(id) {
    return this.sql.history.all(this.row(id).id);
  }

  writeNew(config, reason) {
    this.sql.addActivity.run(config.activity_id, JSON.stringify(config));
    this.sql.activate.run(config.activity_id);
    this.recordVersion(config, 1, reason);
  }

  recordVersion(config, version, reason) {
    this.sql.saveVersion.run(config.activity_id, version, JSON.stringify(config), reason, new Date().toISOString());
    for (const tier of config.tiers) this.sql.ensureTier.run(config.activity_id, tier.prize_id);
  }

  add(config, reason) {
    return this.atomic(() => {
      this.writeNew(config, reason);
      return this.get(config.activity_id);
    });
  }

  remove(id, expectedVersion) {
    return this.atomic(() => {
      const row = this.row(id);
      if (row.version !== expectedVersion) {
        throw new DomainError(409, "version_conflict", "活动版本已更新，请重新确认删除。");
      }
      const wasCurrent = this.sql.clearCurrent.run(id).changes > 0;
      this.sql.deleteActivity.run(id);
      if (wasCurrent) {
        const replacement = this.sql.latestAvailable.get();
        if (replacement) this.sql.activate.run(replacement.id);
      }
    });
  }

  reset(config) {
    return this.atomic(() => {
      this.db.exec("DELETE FROM current_activity; DELETE FROM activities");
      this.writeNew(config, "独立测试活动");
      return { ok: true };
    });
  }

  save(config, expectedVersion, reason) {
    return this.atomic(() => this.revise(config, expectedVersion, reason));
  }

  checkRevision(config, expectedVersion) {
    const id = config.activity_id;
    const row = this.row(id);
    if (row.version !== expectedVersion) throw duplicate();
    const old = JSON.parse(row.config);
    if (row.total > 0 && (config.limits.reset_period !== old.limits.reset_period ||
        (config.limits.reset_period === "daily" && config.time_window.timezone !== old.time_window.timezone))) {
      throw new DomainError(409, "used_period", "活动已有参与记录，修改次数周期或每日重置时区前请复制为新活动。");
    }
    const nextTiers = new Map(config.tiers.map(tier => [tier.prize_id, tier]));
    const oldTiers = new Map(old.tiers.map(tier => [tier.prize_id, tier]));
    const removedPrizes = [];
    for (const { prize_id, issued } of this.sql.inventory.all(id)) {
      const tier = nextTiers.get(prize_id);
      if (issued && (!tier || tier.stock_total < issued ||
          JSON.stringify(tier.reward) !== JSON.stringify(oldTiers.get(prize_id).reward))) {
        throw new DomainError(409, "issued_prize", "已发奖品不能被删除、改面值或把库存降到已发数量以下。");
      }
      if (!tier) removedPrizes.push(prize_id);
    }
    return { row, removedPrizes };
  }

  revise(config, expectedVersion, reason) {
    const id = config.activity_id;
    const { row, removedPrizes } = this.checkRevision(config, expectedVersion);
    for (const prizeId of removedPrizes) this.sql.deleteTier.run(id, prizeId);
    this.sql.editActivity.run(JSON.stringify(config), row.version + 1, id);
    this.recordVersion(config, row.version + 1, reason);
    return this.get(id);
  }

  rollback(id, version, expectedVersion) {
    return this.atomic(() => {
      const row = this.row(id);
      const target = this.sql.oldVersion.get(row.id, version);
      if (!target) throw new DomainError(404, "version_not_found", "找不到该版本。");
      return this.revise(JSON.parse(target.config), expectedVersion, "回滚至 v" + version);
    });
  }

  stats(id) {
    const row = this.row(id);
    const config = JSON.parse(row.config);
    const issued = new Map(this.sql.inventory.all(row.id).map(tier => [tier.prize_id, tier.issued]));
    return {
      tiers: config.tiers.map(({ prize_id, stock_total }) => ({ prize_id, stock_total, issued: issued.get(prize_id) ?? 0 })),
      total_draws: row.total, unique_users: row.users
    };
  }

  period(config, now) {
    return config.limits.reset_period === "daily" ? localDay(now, config.time_window.timezone) : "activity";
  }

  userState(config, user, now) {
    const period = this.period(config, now);
    const counts = this.sql.counts.get(period, config.activity_id, user);
    const bonus = this.sql.bonus.get(config.activity_id, user)?.chances ?? 0;
    return { ...counts, period, bonus, remaining: Math.max(0, config.limits.per_user_draws + bonus - counts.used) };
  }

  profile(id, user) {
    const row = this.row(id);
    const config = JSON.parse(row.config);
    const state = this.userState(config, user, new Date());
    return {
      used_chances: state.used, total_draws: state.total, wins: state.wins,
      bonus_chances: state.bonus, remaining_chances: state.remaining, version: row.version,
      history: this.sql.recent.all(row.id, user).map(item => ({
        ...JSON.parse(item.response), drawn_at: item.drawn_at, version: item.version
      }))
    };
  }

  claimShare(id, user) {
    return this.atomic(() => {
      const config = this.get(id).config;
      closed(config);
      const bonus = config.gameplay_rules?.share_bonus_draws;
      const state = this.userState(config, user, new Date());
      if (!bonus || !state.total) {
        throw new DomainError(409, "share_unavailable", "完成一次参与后，才可领取本活动的分享机会。");
      }
      this.sql.claim.run(config.activity_id, user, bonus);
      return this.profile(config.activity_id, user);
    });
  }

  draw(id, user, requestId = null, pack = undefined) {
    return this.atomic(() => {
      const row = this.row(id);
      if (requestId !== null) {
        const replay = this.sql.replay.get(row.id, user, requestId);
        if (replay) return JSON.parse(replay.response);
      }
      const config = JSON.parse(row.config);
      closed(config);
      if (config.gameplay === "packing" && !assessPacking(config.packing, pack).ready) {
        throw new DomainError(422, "packing_incomplete", "请先按当前活动的要求装好行李，完成这一关再抽奖。");
      }
      const now = new Date();
      const state = this.userState(config, user, now);
      if (!state.remaining) throw new DomainError(429, "no_chances_left", "参与次数已用完。");

      let prize = null;
      if (config.limits.per_user_wins === null || state.wins < config.limits.per_user_wins) {
        // The draw band never changes when inventory runs out.
        let probability = randomInt(1_000_000_000_000) / 1_000_000_000_000;
        const tier = config.tiers.find(item => {
          probability -= item.probability;
          return probability < 0;
        });
        if (tier && this.sql.issue.run(row.id, tier.prize_id, tier.stock_total).changes === 1) prize = tier;
      }
      const result = {
        prize_id: prize?.prize_id ?? null, remaining_chances: state.remaining - 1,
        reward: prize?.reward ?? null, receipt_id: randomUUID(), activity_version: row.version
      };
      this.sql.remember.run(row.id, user, requestId, state.period, result.prize_id,
        JSON.stringify(result), row.version, now.toISOString());
      this.sql.tally.run(state.total === 0 ? 1 : 0, row.id);
      return result;
    });
  }

  close() {
    this.db.close();
  }
}
