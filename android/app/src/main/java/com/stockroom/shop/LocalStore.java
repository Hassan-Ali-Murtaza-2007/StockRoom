package com.stockroom.shop;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

final class LocalStore extends SQLiteOpenHelper {
    LocalStore(Context context) {
        super(context, "stockroom.db", null, 1);
        setWriteAheadLoggingEnabled(true);
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE settings (name TEXT PRIMARY KEY, value TEXT NOT NULL)");
        db.execSQL("CREATE TABLE outbox (sequence INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, "
                + "account TEXT NOT NULL, event TEXT NOT NULL, error TEXT NOT NULL DEFAULT '')");
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        throw new IllegalStateException("Unsupported local store migration");
    }

    String get(String key) {
        return read(getReadableDatabase(), key);
    }

    void put(String key, String value) {
        write(getWritableDatabase(), key, value);
    }

    void enqueue(JSONObject entry) throws JSONException {
        ContentValues values = new ContentValues();
        values.put("id", entry.getString("id"));
        values.put("account", entry.getString("account"));
        values.put("event", entry.getJSONObject("event").toString());
        getWritableDatabase().insertOrThrow("outbox", null, values);
    }

    JSONArray list(String account) throws JSONException {
        JSONArray records = new JSONArray();
        String[] columns = {"id", "event", "error"};
        try (Cursor cursor = getReadableDatabase().query("outbox", columns, "account = ?",
                new String[] {account}, null, null, "sequence")) {
            while (cursor.moveToNext()) {
                records.put(new JSONObject()
                        .put("id", cursor.getString(0))
                        .put("event", new JSONObject(cursor.getString(1)))
                        .put("error", cursor.getString(2))
                        .put("account", account));
            }
        }
        return records;
    }

    void finish(String account, JSONObject response) throws JSONException {
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            String key = "snapshot:" + account;
            String previous = read(db, key);
            if (previous.equals("null")
                    || new JSONObject(previous).getLong("syncedAt") <= response.getLong("syncedAt")) {
                write(db, key, response.toString());
            }
            JSONArray accepted = response.getJSONArray("accepted");
            for (int index = 0; index < accepted.length(); index++) {
                db.delete("outbox", "account = ? AND id = ?", new String[] {account, accepted.getString(index)});
            }
            JSONArray rejected = response.getJSONArray("rejected");
            for (int index = 0; index < rejected.length(); index++) {
                JSONObject item = rejected.getJSONObject(index);
                ContentValues values = new ContentValues();
                values.put("error", item.getString("reason"));
                db.update("outbox", values, "account = ? AND id = ?", new String[] {account, item.getString("id")});
            }
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
    }

    private static String read(SQLiteDatabase db, String key) {
        try (Cursor cursor = db.query("settings", new String[] {"value"}, "name = ?",
                new String[] {key}, null, null, null)) {
            return cursor.moveToFirst() ? cursor.getString(0) : "null";
        }
    }

    private static void write(SQLiteDatabase db, String key, String value) {
        ContentValues values = new ContentValues();
        values.put("name", key);
        values.put("value", value);
        db.insertWithOnConflict("settings", null, values, SQLiteDatabase.CONFLICT_REPLACE);
    }
}
