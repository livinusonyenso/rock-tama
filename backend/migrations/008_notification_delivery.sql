-- D-149: delivery tracking for outbox notifications. Additive: two nullable columns and one index.
-- sent_at: when the provider accepted the message (status 'sent'). provider_message_id: the provider's id
-- (Resend), to look a message up in the provider dashboard. Existing grants on commerce tables cover them.
ALTER TABLE commerce.notifications
  ADD COLUMN sent_at TIMESTAMPTZ,
  ADD COLUMN provider_message_id TEXT CHECK (char_length(provider_message_id) <= 200);

-- Admin monitoring lists external messages by status, newest first.
CREATE INDEX notifications_monitor_idx ON commerce.notifications (status, created_at DESC) WHERE channel <> 'in_app';
