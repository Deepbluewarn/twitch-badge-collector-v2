/** 넣은 순서로 limit개까지만 두는 Set, Map. 넘으면 오래된 것부터 지운다. 방송을 오래 켜 두면 끝없이 쌓이는 기록에 쓴다 */
export class CappedSet<T> extends Set<T> {
    constructor(private readonly limit: number) { super(); }
    add(value: T): this {
        super.add(value);
        if (this.size > this.limit) this.delete(this.values().next().value!);
        return this;
    }
}

export class CappedMap<K, V> extends Map<K, V> {
    constructor(private readonly limit: number) { super(); }
    set(key: K, value: V): this {
        super.set(key, value);
        if (this.size > this.limit) this.delete(this.keys().next().value!);
        return this;
    }
}
