<?php

namespace App\Http\Controllers;

use App\Events\NotificationUpdated;
use Illuminate\Support\Facades\Auth;

class NotificationController extends Controller
{
    public function index()
    {
        $user = Auth::user();

        $notifications = $user->notifications()
            ->take(20)
            ->get()
            ->map(fn ($n) => [
                'id'         => $n->id,
                'kind'       => class_basename($n->type),
                'data'       => $n->data,
                'read_at'    => $n->read_at,
                'created_at' => $n->created_at,
                'updated_at' => $n->updated_at,
            ]);

        return response()->json([
            'notifications' => $notifications,
            'unread_count'  => $user->unreadNotifications()->count(),
        ]);
    }

    public function markOneRead(string $id)
    {
        $user = Auth::user();

        $notification = $user->notifications()->where('id', $id)->firstOrFail();
        $notification->markAsRead();

        $snapshot = $user->notifications()->take(20)->get()->map(fn ($n) => [
            'id'         => $n->id,
            'kind'       => class_basename($n->type),
            'data'       => $n->data,
            'read_at'    => $n->read_at,
            'created_at' => $n->created_at,
        ])->all();

        $unreadCount = $user->unreadNotifications()->count();

        broadcast(new NotificationUpdated($user->getKey(), $snapshot, $unreadCount));

        return response()->json(['success' => true]);
    }

    public function markAllRead()
    {
        $user = Auth::user();
        $user->unreadNotifications->markAsRead();

        $snapshot = $user->notifications()->take(20)->get()->map(fn ($n) => [
            'id'         => $n->id,
            'kind'       => class_basename($n->type),
            'data'       => $n->data,
            'read_at'    => $n->read_at,
            'created_at' => $n->created_at,
        ])->all();

        broadcast(new NotificationUpdated($user->getKey(), $snapshot, 0));

        return response()->json(['success' => true]);
    }
}
