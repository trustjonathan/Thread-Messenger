export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  public: {
    Tables: {
      blocks: {
        Row: {
          blocked_id: string
          blocker_id: string
          created_at: string
        }
        Insert: {
          blocked_id: string
          blocker_id: string
          created_at?: string
        }
        Update: {
          blocked_id?: string
          blocker_id?: string
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "blocks_blocked_id_fkey"
            columns: ["blocked_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "blocks_blocker_id_fkey"
            columns: ["blocker_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      conversation_members: {
        Row: {
          conversation_id: string
          joined_at: string
          last_delivered_at: string | null
          last_read_at: string
          removed_at: string | null
          role: string
          user_id: string
        }
        Insert: {
          conversation_id: string
          joined_at?: string
          last_delivered_at?: string | null
          last_read_at?: string
          removed_at?: string | null
          role?: string
          user_id: string
        }
        Update: {
          conversation_id?: string
          joined_at?: string
          last_delivered_at?: string | null
          last_read_at?: string
          removed_at?: string | null
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversation_members_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversation_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      conversations: {
        Row: {
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          kind: string
          title: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          kind?: string
          title?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          kind?: string
          title?: string | null
        }
        Relationships: []
      }
      direct_conversation_pairs: {
        Row: {
          conversation_id: string
          user_high_id: string
          user_low_id: string
        }
        Insert: {
          conversation_id: string
          user_high_id: string
          user_low_id: string
        }
        Update: {
          conversation_id?: string
          user_high_id?: string
          user_low_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "direct_conversation_pairs_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: true
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "direct_conversation_pairs_user_high_id_fkey"
            columns: ["user_high_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "direct_conversation_pairs_user_low_id_fkey"
            columns: ["user_low_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          body: string
          client_id: string
          conversation_id: string
          created_at: string
          edited_at: string | null
          id: string
          image_asset_id: string | null
          is_read_once: boolean
          sender_id: string
        }
        Insert: {
          body: string
          client_id: string
          conversation_id: string
          created_at?: string
          edited_at?: string | null
          id?: string
          image_asset_id?: string | null
          is_read_once?: boolean
          sender_id: string
        }
        Update: {
          body?: string
          client_id?: string
          conversation_id?: string
          created_at?: string
          edited_at?: string | null
          id?: string
          image_asset_id?: string | null
          is_read_once?: boolean
          sender_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_image_asset_id_fkey"
            columns: ["image_asset_id"]
            isOneToOne: false
            referencedRelation: "image_assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_seed: string | null
          created_at: string
          display_name: string
          id: string
          last_seen_at: string | null
          username: string
          username_set: boolean
        }
        Insert: {
          avatar_seed?: string | null
          created_at?: string
          display_name: string
          id: string
          last_seen_at?: string | null
          username: string
          username_set?: boolean
        }
        Update: {
          avatar_seed?: string | null
          created_at?: string
          display_name?: string
          id?: string
          last_seen_at?: string | null
          username?: string
          username_set?: boolean
        }
        Relationships: []
      }
      reports: {
        Row: {
          created_at: string
          id: string
          message_id: string | null
          reason: string
          reporter_id: string
          user_id: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          message_id?: string | null
          reason: string
          reporter_id: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          message_id?: string | null
          reason?: string
          reporter_id?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "reports_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      forums: {
        Row: {
          archived_at: string | null
          banner_image_asset_id: string | null
          created_at: string
          created_by: string | null
          description: string
          id: string
          name: string
          slug: string
        }
        Insert: {
          archived_at?: string | null
          banner_image_asset_id?: string | null
          created_at?: string
          created_by?: string | null
          description: string
          id?: string
          name: string
          slug: string
        }
        Update: {
          archived_at?: string | null
          banner_image_asset_id?: string | null
          created_at?: string
          created_by?: string | null
          description?: string
          id?: string
          name?: string
          slug?: string
        }
        Relationships: [
          {
            foreignKeyName: "forums_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "forums_banner_image_asset_id_fkey"
            columns: ["banner_image_asset_id"]
            isOneToOne: false
            referencedRelation: "image_assets"
            referencedColumns: ["id"]
          },
        ]
      }
      forum_members: {
        Row: {
          banned_at: string | null
          forum_id: string
          joined_at: string
          left_at: string | null
          role: string
          user_id: string
        }
        Insert: {
          banned_at?: string | null
          forum_id: string
          joined_at?: string
          left_at?: string | null
          role: string
          user_id: string
        }
        Update: {
          banned_at?: string | null
          forum_id?: string
          joined_at?: string
          left_at?: string | null
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "forum_members_forum_id_fkey"
            columns: ["forum_id"]
            isOneToOne: false
            referencedRelation: "forums"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "forum_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      forum_posts: {
        Row: {
          author_id: string
          body: string
          created_at: string
          deleted_at: string | null
          edited_at: string | null
          forum_id: string
          id: string
          image_asset_id: string | null
          title: string
        }
        Insert: {
          author_id: string
          body: string
          created_at?: string
          deleted_at?: string | null
          edited_at?: string | null
          forum_id: string
          id?: string
          image_asset_id?: string | null
          title: string
        }
        Update: {
          author_id?: string
          body?: string
          created_at?: string
          deleted_at?: string | null
          edited_at?: string | null
          forum_id?: string
          id?: string
          image_asset_id?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "forum_posts_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "forum_posts_forum_id_fkey"
            columns: ["forum_id"]
            isOneToOne: false
            referencedRelation: "forums"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "forum_posts_image_asset_id_fkey"
            columns: ["image_asset_id"]
            isOneToOne: false
            referencedRelation: "image_assets"
            referencedColumns: ["id"]
          },
        ]
      }
      forum_comments: {
        Row: {
          author_id: string
          body: string
          created_at: string
          deleted_at: string | null
          id: string
          image_asset_id: string | null
          post_id: string
        }
        Insert: {
          author_id: string
          body: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          image_asset_id?: string | null
          post_id: string
        }
        Update: {
          author_id?: string
          body?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          image_asset_id?: string | null
          post_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "forum_comments_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "forum_comments_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "forum_posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "forum_comments_image_asset_id_fkey"
            columns: ["image_asset_id"]
            isOneToOne: false
            referencedRelation: "image_assets"
            referencedColumns: ["id"]
          },
        ]
      }
      forum_reports: {
        Row: {
          author_id_snapshot: string
          created_at: string
          forum_id: string
          id: string
          kind: string
          reason: string
          reporter_id: string
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          target_id: string
          text_snapshot: string
        }
        Insert: {
          author_id_snapshot: string
          created_at?: string
          forum_id: string
          id?: string
          kind: string
          reason: string
          reporter_id: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          target_id: string
          text_snapshot: string
        }
        Update: {
          author_id_snapshot?: string
          created_at?: string
          forum_id?: string
          id?: string
          kind?: string
          reason?: string
          reporter_id?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          target_id?: string
          text_snapshot?: string
        }
        Relationships: [
          {
            foreignKeyName: "forum_reports_author_id_snapshot_fkey"
            columns: ["author_id_snapshot"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "forum_reports_forum_id_fkey"
            columns: ["forum_id"]
            isOneToOne: false
            referencedRelation: "forums"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "forum_reports_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "forum_reports_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      image_assets: {
        Row: {
          bucket: string
          created_at: string
          deleted_at: string | null
          id: string
          kind: string
          mime_type: string
          opened_at: string | null
          owner_id: string
          scope_id: string | null
          size_bytes: number
          status: string
          storage_deleted_at: string | null
          storage_path: string
        }
        Insert: {
          bucket: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          kind: string
          mime_type: string
          opened_at?: string | null
          owner_id: string
          scope_id?: string | null
          size_bytes: number
          status?: string
          storage_deleted_at?: string | null
          storage_path: string
        }
        Update: {
          bucket?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          kind?: string
          mime_type?: string
          opened_at?: string | null
          owner_id?: string
          scope_id?: string | null
          size_bytes?: number
          status?: string
          storage_deleted_at?: string | null
          storage_path?: string
        }
        Relationships: []
      }
      chat_media_opens: {
        Row: { asset_id: string; opened_at: string; user_id: string }
        Insert: { asset_id: string; opened_at?: string; user_id: string }
        Update: { asset_id?: string; opened_at?: string; user_id?: string }
        Relationships: []
      }
      image_reports: {
        Row: {
          asset_id: string
          created_at: string
          expires_at: string
          id: string
          reason: string
          reporter_id: string
          reviewed_at: string | null
          reviewed_by: string | null
          snapshot_path: string | null
          status: string
        }
        Insert: {
          asset_id: string
          created_at?: string
          expires_at: string
          id?: string
          reason: string
          reporter_id: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          snapshot_path?: string | null
          status?: string
        }
        Update: {
          asset_id?: string
          created_at?: string
          expires_at?: string
          id?: string
          reason?: string
          reporter_id?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          snapshot_path?: string | null
          status?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      get_or_create_direct_conversation: {
        Args: { p_other_user_id: string }
        Returns: string
      }
      list_conversations: {
        Args: never
        Returns: {
          conversation_id: string
          created_at: string
          kind: string
          title: string | null
          description: string | null
          created_by: string | null
          last_message_body: string
          last_message_created_at: string
          last_message_id: string
          last_message_sender_id: string
          member_count: number
          other_avatar_seed: string | null
          other_avatar_asset_id: string | null
          other_display_name: string | null
          other_last_delivered_at: string | null
          other_last_read_at: string | null
          other_user_id: string | null
          other_username: string | null
          unread_count: number
        }[]
      }
      consume_read_once: { Args: { p_conversation_id: string }; Returns: string[] }
      delete_message: { Args: { p_message_id: string }; Returns: undefined }
      edit_message: {
        Args: { p_body: string; p_message_id: string }
        Returns: {
          body: string
          client_id: string
          conversation_id: string
          created_at: string
          edited_at: string | null
          id: string
          image_asset_id: string | null
          is_read_once: boolean
          sender_id: string
        }
        SetofOptions: {
          from: "*"
          to: "messages"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      mark_delivered: { Args: { p_conversation_id: string }; Returns: undefined }
      add_group_members: { Args: { p_conversation_id: string; p_usernames: string[] }; Returns: { out_username: string; out_status: string }[] }
      create_group: { Args: { p_title: string; p_member_usernames: string[] }; Returns: string }
      delete_group: { Args: { p_conversation_id: string }; Returns: undefined }
      leave_group: { Args: { p_conversation_id: string }; Returns: undefined }
      list_group_members: {
        Args: { p_conversation_id: string }
        Returns: { user_id: string; username: string; display_name: string; avatar_seed: string | null; avatar_asset_id: string | null; role: string; joined_at: string; last_read_at: string }[]
      }
      search_users_by_prefix: {
        Args: { p_query: string }
        Returns: { id: string; username: string; display_name: string; avatar_seed: string | null; avatar_asset_id: string | null }[]
      }
      search_messages: {
        Args: { p_query: string }
        Returns: { conversation_id: string; message_id: string; body: string; created_at: string }[]
      }
      set_typing: { Args: { p_conversation_id: string }; Returns: undefined }
      update_avatar_seed: { Args: { p_seed: string }; Returns: string }
      update_group_description: { Args: { p_conversation_id: string; p_description: string }; Returns: string }
      remove_group_member: { Args: { p_conversation_id: string; p_user_id: string }; Returns: undefined }
      rename_group: { Args: { p_conversation_id: string; p_title: string }; Returns: string }
      mark_read: { Args: { p_conversation_id: string }; Returns: undefined }
      report_content: {
        Args:
          | { p_message_id: string; p_reason: string; p_user_id: string }
          | { p_forum_id: string; p_kind: string; p_reason: string; p_target_id: string }
        Returns: string
      }
      search_user_by_username: {
        Args: { p_username: string }
        Returns: {
          avatar_seed: string | null
          avatar_asset_id: string | null
          display_name: string
          id: string
          username: string
        }[]
      }
      send_message: {
        Args: {
          p_body: string
          p_client_id: string
          p_conversation_id: string
          p_image_asset_id?: string | null
          p_is_read_once?: boolean
        }
        Returns: {
          body: string
          client_id: string
          conversation_id: string
          created_at: string
          edited_at: string | null
          id: string
          image_asset_id: string | null
          is_read_once: boolean
          sender_id: string
        }
        SetofOptions: {
          from: "*"
          to: "messages"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_username: { Args: { p_username: string }; Returns: undefined }
      update_last_seen: { Args: never; Returns: undefined }
      update_display_name: { Args: { p_display_name: string }; Returns: undefined }
      list_blocked_users: {
        Args: never
        Returns: { id: string; username: string; display_name: string }[]
      }
      get_my_invite_code: { Args: never; Returns: string }
      regenerate_invite_code: { Args: never; Returns: string }
      resolve_invite: {
        Args: { p_code: string }
        Returns: { username: string; display_name: string; avatar_seed: string | null; avatar_asset_id: string | null }[]
      }
      redeem_invite: { Args: { p_code: string }; Returns: string }
      get_forum_preview: {
        Args: { p_slug: string }
        Returns: { description: string; member_count: number; name: string; slug: string }[]
      }
      get_forum_banner_image: {
        Args: { p_slug: string }
        Returns: { asset_id: string }[]
      }
      get_visible_avatar_assets: {
        Args: { p_user_ids: string[] }
        Returns: { asset_id: string; user_id: string }[]
      }
      get_my_avatar_asset: { Args: never; Returns: string | null }
      set_forum_banner: {
        Args: { p_forum_id: string; p_image_asset_id: string | null }
        Returns: undefined
      }
      list_forums: {
        Args: { p_cursor_created_at?: string; p_cursor_id?: string; p_limit?: number }
        Returns: {
          banner_image_asset_id: string | null
          can_manage_banner: boolean
          created_at: string
          description: string
          id: string
          is_member: boolean
          member_count: number
          name: string
          slug: string
        }[]
      }
      get_forum: {
        Args: { p_slug: string }
        Returns: {
          banner_image_asset_id: string | null
          can_manage_banner: boolean
          created_at: string
          description: string
          id: string
          is_member: boolean
          member_count: number
          name: string
          slug: string
        }[]
      }
      create_forum: {
        Args: { p_description: string; p_name: string; p_slug: string }
        Returns: string
      }
      archive_forum: { Args: { p_forum_id: string }; Returns: undefined }
      promote_forum_moderator: {
        Args: { p_forum_id: string; p_user_id: string }
        Returns: undefined
      }
      join_forum: { Args: { p_forum_id: string }; Returns: undefined }
      leave_forum: { Args: { p_forum_id: string }; Returns: undefined }
      list_posts: {
        Args: { p_cursor_created_at?: string; p_cursor_id?: string; p_forum_id: string; p_limit?: number }
        Returns: {
          author_avatar_asset_id: string | null
          author_avatar_seed: string | null
          author_display_name: string | null
          author_id: string
          author_username: string | null
          body: string
          comment_count: number
          created_at: string
          deleted_at: string | null
          edited_at: string | null
          forum_id: string
          id: string
          image_asset_id: string | null
          title: string
        }[]
      }
      get_post: {
        Args: { p_post_id: string }
        Returns: {
          author_avatar_asset_id: string | null
          author_avatar_seed: string | null
          author_display_name: string | null
          author_id: string
          author_username: string | null
          body: string
          comment_count: number
          created_at: string
          deleted_at: string | null
          edited_at: string | null
          forum_id: string
          id: string
          image_asset_id: string | null
          title: string
        }[]
      }
      create_post: {
        Args: { p_body: string; p_forum_id: string; p_image_asset_id?: string; p_title: string }
        Returns: {
          author_avatar_asset_id: string | null
          author_avatar_seed: string | null
          author_display_name: string | null
          author_id: string
          author_username: string | null
          body: string
          comment_count: number
          created_at: string
          deleted_at: string | null
          edited_at: string | null
          forum_id: string
          id: string
          image_asset_id: string | null
          title: string
        }[]
      }
      list_comments: {
        Args: { p_cursor_created_at?: string; p_cursor_id?: string; p_limit?: number; p_post_id: string }
        Returns: {
          author_avatar_asset_id: string | null
          author_avatar_seed: string | null
          author_display_name: string | null
          author_id: string
          author_username: string | null
          body: string
          created_at: string
          deleted_at: string | null
          id: string
          image_asset_id: string | null
          post_id: string
        }[]
      }
      create_comment: {
        Args: { p_body: string; p_image_asset_id?: string; p_post_id: string }
        Returns: {
          author_avatar_asset_id: string | null
          author_avatar_seed: string | null
          author_display_name: string | null
          author_id: string
          author_username: string | null
          body: string
          created_at: string
          deleted_at: string | null
          id: string
          image_asset_id: string | null
          post_id: string
        }[]
      }
      delete_post: { Args: { p_post_id: string }; Returns: undefined }
      delete_comment: { Args: { p_comment_id: string }; Returns: undefined }
      resolve_report: { Args: { p_report_id: string; p_status: string }; Returns: undefined }
      ban_forum_member: { Args: { p_forum_id: string; p_user_id: string }; Returns: undefined }
      unban_forum_member: { Args: { p_forum_id: string; p_user_id: string }; Returns: undefined }
      get_image_config: { Args: never; Returns: Json }
      prepare_image_upload: {
        Args: { p_bucket: string; p_mime_type: string; p_size_bytes: number; p_scope_id?: string }
        Returns: { asset_id: string; bucket: string; path: string }[]
      }
      finalize_image_upload: { Args: { p_asset_id: string }; Returns: undefined }
      replace_avatar: {
        Args: { p_asset_id: string }
        Returns: { bucket: string; id: string; path: string }[]
      }
      remove_avatar: {
        Args: never
        Returns: { id: string; bucket: string; path: string }[]
      }
      set_avatar_seed: {
        Args: { p_seed: string }
        Returns: { bucket: string; id: string; path: string }[]
      }
      authorize_image_read: {
        Args: { p_asset_ids: string[] }
        Returns: { bucket: string; expires_in: number; id: string; path: string }[]
      }
      authorize_public_forum_banner: {
        Args: { p_asset_ids: string[] }
        Returns: { bucket: string; expires_in: number; id: string; path: string }[]
      }
      mark_image_opened: { Args: { p_asset_id: string }; Returns: boolean }
      report_image: { Args: { p_asset_id: string; p_reason: string }; Returns: string }
      authorize_report_snapshot: {
        Args: { p_report_id: string }
        Returns: {
          asset_id: string
          bucket: string
          extension: string
          path: string
          report_id: string
        }[]
      }
      get_storage_usage: {
        Args: never
        Returns: {
          by_bucket: Json
          can_accept_upload: boolean
          images_enabled: boolean
          limit_bytes: number
          metadata_source: string
          refusal_bytes: number
          total_bytes: number
        }[]
      }
      get_image_cleanup_targets: {
        Args: never
        Returns: { asset_id: string | null; bucket: string; path: string; report_id: string | null }[]
      }
      attach_image_report_snapshot: {
        Args: { p_report_id: string; p_snapshot_path: string }
        Returns: undefined
      }
      confirm_image_cleanup: {
        Args: { p_asset_ids: string[]; p_report_ids: string[] }
        Returns: { deleted_count: number; kind: string }[]
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const

