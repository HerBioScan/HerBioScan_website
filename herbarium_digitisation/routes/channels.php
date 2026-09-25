<?php

use Illuminate\Support\Facades\Broadcast;

// User model's primary key is user_id, not id — it has no id attribute/alias.
Broadcast::channel('App.Models.User.{id}', function ($user, $id) {
    return (int) $user->user_id === (int) $id;
});

/*
 * Private channel authorization for HerbaScan digitisation job updates.
 * A user may only subscribe to their own job progress updates.
 */
Broadcast::channel('digitisation.user.{userId}', function ($user, int $userId) {
    return (int) $user->user_id === $userId;
});

/*
 * Private channel authorization for phone-scan connect/photo status pushes.
 * A user may only subscribe to their own phone's live status.
 */
Broadcast::channel('mobile-scan.user.{userId}', function ($user, int $userId) {
    return (int) $user->user_id === $userId;
});

Broadcast::channel('notifications.user.{userId}', function ($user, int $userId) {
    return (int) $user->user_id === $userId;
});

Broadcast::channel('identification.user.{userId}', function ($user, int $userId) {
    return (int) $user->user_id === $userId;
});

/*
 * Private channel authorization for WFO import job status updates.
 * Only the initiating admin, and only while still an admin, may subscribe.
 */
Broadcast::channel('wfo-import.admin.{userId}', function ($user, int $userId) {
    return (int) $user->user_id === $userId && $user->role === 'admin';
});

/*
 * Private channel authorization for PCD retrain run status updates.
 * Only the initiating admin, and only while still an admin, may subscribe.
 */
Broadcast::channel('pcd-retrain.admin.{userId}', function ($user, int $userId) {
    return (int) $user->user_id === $userId && $user->role === 'admin';
});
