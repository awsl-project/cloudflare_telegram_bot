import { DatabaseSync } from "node:sqlite";

export function database(t) {
    const sqlite = new DatabaseSync(":memory:");
    t.after(() => sqlite.close());
    return {
        batch: (items) => items.map((item) => item.run()),
        prepare(sql) {
            let params = [];
            const indexes = [];
            const stmt = () => sqlite.prepare(sql);
            sql = sql.replace(/\?(\d+)/g, (_, index) => {
                indexes.push(+index - 1);
                return "?";
            });
            return {
                bind(...args) {
                    params = indexes.length ? indexes.map((i) => args[i]) : args;
                    return this;
                },
                first(key) {
                    const row = stmt().get(...params);
                    return key ? row?.[key] : row;
                },
                all() {
                    return { results: stmt().all(...params) };
                },
                run() {
                    return { meta: stmt().run(...params) };
                },
            };
        },
    };
}
