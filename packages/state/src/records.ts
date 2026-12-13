"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { Immutable } from "./immutable.js";

type KeyedRecord = { readonly id: string | number };
export type RecordSnapshot<T extends KeyedRecord> = {
  readonly [K in keyof T]: K extends "id" ? T[K] : Immutable<T[K]>;
};
type RecordInput<T extends KeyedRecord> = T | RecordSnapshot<T>;
type Listener = () => void;
type Subscription = { listener: Listener };
type Channel = { subscriptions: Set<Subscription> };

export type RecordStore<T extends KeyedRecord> = {
  get(id: T["id"]): RecordSnapshot<T> | undefined;
  getIds(): readonly T["id"][];
  useRecord(id: T["id"]): RecordSnapshot<T> | undefined;
  useIds(): readonly T["id"][];
  upsertMany(records: Iterable<RecordInput<T>>): void;
  replaceMany(records: Iterable<RecordInput<T>>): void;
  removeMany(ids: Iterable<T["id"]>): void;
};

function checkId(id: unknown): asserts id is string | number {
  if (typeof id !== "string" && (typeof id !== "number" || !Number.isFinite(id))) {
    throw new TypeError("Record IDs must be strings or finite numbers");
  }
}

function readId(record: KeyedRecord): unknown {
  const property = record == null ? undefined : Object.getOwnPropertyDescriptor(record, "id");
  if (!property || !Object.hasOwn(property, "value")) {
    throw new TypeError("Records must have their own ID data property");
  }
  return property.value;
}

function validateRecord(record: KeyedRecord, id: KeyedRecord["id"]): void {
  if (readId(record) !== id) throw new TypeError("Record ID changed while reading the input");
}

function freezeRecord(record: KeyedRecord, id: KeyedRecord["id"]): void {
  Object.freeze(record);
  if (readId(record) !== id) throw new TypeError("Record ID changed while freezing the input");
}

export function createRecordStore<T extends KeyedRecord>(initial?: Iterable<RecordInput<T>>): RecordStore<T> {
  type Id = T["id"];
  type Snapshot = RecordSnapshot<T>;

  function collectRecords(input: Iterable<RecordInput<T>>): Map<Id, Snapshot> {
    const collected = new Map<Id, Snapshot>();
    for (const record of input) {
      const id = readId(record);
      checkId(id);
      collected.set(id as Id, record as Snapshot);
    }
    // Iterators can reuse records or mutate them after yielding.
    collected.forEach(validateRecord);
    return collected;
  }

  let records = initial === undefined ? new Map<Id, Snapshot>() : collectRecords(initial);
  records.forEach(freezeRecord);
  const recordChannels = new Map<Id, Channel>();
  const idsChannel: Channel = { subscriptions: new Set() };
  const pending = new Set<Channel>();
  const initialSize = typeof window === "undefined" ? undefined : records.size;
  let delivering: Set<Subscription> | undefined;
  let cachedIds: readonly Id[] | undefined;
  let hydrationRecords: Map<Id, Snapshot | undefined> | undefined;
  let hydrationIds: readonly Id[] | undefined = initialSize === 0 ? getIds() : undefined;

  function subscribe(channel: Channel, listener: Listener, close?: () => void): () => void {
    const entry = { listener };
    if (channel.subscriptions === delivering) channel.subscriptions = new Set(delivering);
    channel.subscriptions.add(entry);
    return () => {
      if (!channel.subscriptions.has(entry)) return;
      if (channel.subscriptions === delivering) channel.subscriptions = new Set(delivering);
      channel.subscriptions.delete(entry);
      if (!channel.subscriptions.size) close?.();
    };
  }

  function subscribeRecord(id: Id, listener: Listener): () => void {
    let channel = recordChannels.get(id);
    if (!channel) recordChannels.set(id, channel = { subscriptions: new Set() });
    return subscribe(channel, listener, () => recordChannels.delete(id));
  }

  function subscribeIds(listener: Listener): () => void {
    return subscribe(idsChannel, listener);
  }

  function queue(channel: Channel | undefined): void {
    if (channel?.subscriptions.size) pending.add(channel);
  }

  function deliver(membershipChanged: boolean): void {
    if (membershipChanged) {
      cachedIds = undefined;
      queue(idsChannel);
    }
    if (delivering) return;

    let failure: { error: unknown } | undefined;
    try {
      // Reentrant writes can queue another delivery after the current channel.
      for (const channel of pending) {
        pending.delete(channel);
        delivering = channel.subscriptions;
        for (const { listener } of delivering) {
          try {
            listener();
          } catch (error) {
            failure ??= { error };
          }
        }
      }
    } finally {
      delivering = undefined;
    }
    if (failure) throw failure.error;
  }

  function get(id: Id): Snapshot | undefined {
    return records.get(id);
  }

  function getIds(): readonly Id[] {
    return cachedIds ??= Object.freeze([...records.keys()]);
  }

  function getServerRecord(id: Id): Snapshot | undefined {
    if (initialSize === 0) return undefined;
    return hydrationRecords?.has(id) ? hydrationRecords.get(id) : get(id);
  }

  function getServerIds(): readonly Id[] {
    return hydrationIds ?? getIds();
  }

  function useRecord(id: Id): Snapshot | undefined {
    const listen = useCallback((listener: Listener) => subscribeRecord(id, listener), [id, subscribeRecord]);
    const read = useCallback(() => get(id), [id, get]);
    const readServer = useCallback(() => getServerRecord(id), [id, getServerRecord]);
    return useSyncExternalStore(listen, read, readServer);
  }

  function useIds(): readonly Id[] {
    return useSyncExternalStore(subscribeIds, getIds, getServerIds);
  }

  function prepareRecords(input: Iterable<RecordInput<T>>): Map<Id, Snapshot> {
    const updates = collectRecords(input);
    // Freeze every replacement before publishing any part of the batch.
    for (const [id, record] of updates) {
      if (records.get(id) !== record) freezeRecord(record, id);
    }
    return updates;
  }

  function queueRecord(id: Id, previous: Snapshot | undefined, removed = false): void {
    if (initialSize) {
      // A delayed boundary must see the seed, even after removal and reinsertion.
      const original = hydrationRecords ??= new Map();
      if (!original.has(id)) original.set(id, previous);
      else if (removed && original.get(id) === undefined) original.delete(id);
    }
    queue(recordChannels.get(id));
  }

  function upsertMany(input: Iterable<RecordInput<T>>): void {
    const updates = prepareRecords(input);
    let membershipChanged = false;
    for (const [id, record] of updates) {
      const previous = records.get(id);
      if (previous === record) continue;
      if (previous === undefined) {
        if (initialSize) hydrationIds ??= getIds();
        membershipChanged = true;
      }
      records.set(id, record);
      queueRecord(id, previous);
    }
    deliver(membershipChanged);
  }

  function replaceMany(input: Iterable<RecordInput<T>>): void {
    const next = prepareRecords(input);
    const order = records.keys();
    let membershipChanged = next.size !== records.size;
    for (const [id, record] of next) {
      if (!membershipChanged && order.next().value !== id) membershipChanged = true;
      const previous = records.get(id);
      if (previous !== record) queueRecord(id, previous);
    }
    if (membershipChanged) {
      if (initialSize) hydrationIds ??= getIds();
      for (const [id, previous] of records) {
        if (!next.has(id)) queueRecord(id, previous, true);
      }
    }
    records = next;
    deliver(membershipChanged);
  }

  function removeMany(input: Iterable<Id>): void {
    const ids = new Set<Id>();
    for (const id of input) {
      checkId(id);
      ids.add(id);
    }
    let membershipChanged = false;
    for (const id of ids) {
      const previous = records.get(id);
      if (previous === undefined) continue;
      if (initialSize) hydrationIds ??= getIds();
      records.delete(id);
      membershipChanged = true;
      queueRecord(id, previous, true);
    }
    deliver(membershipChanged);
  }

  return { get, getIds, useRecord, useIds, upsertMany, replaceMany, removeMany };
}
