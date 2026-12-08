package com.stockroom.shop;

import android.content.Context;
import androidx.annotation.NonNull;
import androidx.work.Constraints;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public final class SyncWorker extends Worker {
    public SyncWorker(@NonNull Context context, @NonNull WorkerParameters parameters) {
        super(context, parameters);
    }

    static void schedule(Context context) {
        Constraints requiringInternet = new Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build();
        OneTimeWorkRequest request = new OneTimeWorkRequest.Builder(SyncWorker.class)
                .setConstraints(requiringInternet)
                .build();
        WorkManager.getInstance(context).enqueueUniqueWork("stockroom-outbox",
                ExistingWorkPolicy.APPEND_OR_REPLACE, request);
    }

    @NonNull
    @Override
    public Result doWork() {
        try (LocalStore store = new LocalStore(getApplicationContext())) {
            String activeSession = store.get("session");
            if (activeSession.equals("null")) return Result.success();

            JSONObject session = new JSONObject(activeSession);
            String account = session.getJSONObject("user").getString("username");
            String token = session.getString("token");
            JSONArray records = store.list(account);
            JSONArray batch = new JSONArray();
            for (int index = 0; index < records.length() && !isStopped(); index++) {
                JSONObject record = records.getJSONObject(index);
                if (!record.getString("error").isEmpty()) continue;
                batch.put(record.getJSONObject("event"));
                if (batch.length() == 100) {
                    if (!activeSession.equals(store.get("session"))) return Result.success();
                    store.finish(account, upload(token, batch));
                    batch = new JSONArray();
                }
            }
            if (batch.length() > 0 && !isStopped() && activeSession.equals(store.get("session"))) {
                store.finish(account, upload(token, batch));
            }
            return Result.success();
        } catch (SignInRequired error) {
            return Result.success();
        } catch (IOException | JSONException error) {
            return Result.retry();
        }
    }

    private JSONObject upload(String token, JSONArray events) throws IOException, JSONException {
        URL url = new URL(BuildConfig.SHOP_SERVER_URL + "/api/sync");
        HttpURLConnection connection = (HttpURLConnection) url.openConnection();
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(15_000);
            connection.setReadTimeout(20_000);
            connection.setRequestMethod("POST");
            connection.setDoOutput(true);
            connection.setRequestProperty("Authorization", "Bearer " + token);
            connection.setRequestProperty("Content-Type", "application/json");
            byte[] payload = new JSONObject().put("events", events).toString().getBytes(StandardCharsets.UTF_8);
            try (OutputStream out = connection.getOutputStream()) {
                out.write(payload);
            }
            int status = connection.getResponseCode();
            if (status == 401) throw new SignInRequired();
            if (status != 200) throw new IOException("Sync returned " + status);
            StringBuilder response = new StringBuilder();
            try (BufferedReader in = new BufferedReader(
                    new InputStreamReader(connection.getInputStream(), StandardCharsets.UTF_8))) {
                String line;
                while ((line = in.readLine()) != null) response.append(line);
            }
            return new JSONObject(response.toString());
        } finally {
            connection.disconnect();
        }
    }

    private static final class SignInRequired extends IOException {}
}
