namespace Baseline.Api.Data;

// The tables of docs/data-model.md. Keys are UUIDv7 made by the API (Guid.CreateVersion7), never by the database.
// Times written by the system are UTC datetimeoffset. Hashes are SHA-256 (32 bytes).

/// <summary>One original of one user.</summary>
public sealed class Document
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public required byte[] OriginalSha256 { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
}

/// <summary>The statuses of a version (ADR-0006, ADR-0016). Stored as text.</summary>
public static class VersionStatus
{
    public const string Uploaded = "Uploaded";
    public const string Blocked = "Blocked";
    public const string PendingReview = "PendingReview";
    public const string Approved = "Approved";
    public const string Archived = "Archived";
    public const string Superseded = "Superseded";
    public const string Failed = "Failed";
}

/// <summary>One masked upload of a document, or a reprocessed copy of one. The table is <c>Version</c>.</summary>
public sealed class DocumentVersion
{
    public Guid Id { get; set; }
    public Guid DocumentId { get; set; }
    public Guid UserId { get; set; }

    /// <summary>The hash of the uploaded ZIP; null for a reprocessed copy.</summary>
    public byte[]? ZipSha256 { get; set; }

    /// <summary>The version whose checked ZIP was copied (U9). No foreign key: a failed source is deleted (ADR-0016).</summary>
    public Guid? ReprocessOf { get; set; }

    public required string Status { get; set; }
    public string? FailReason { get; set; }
    public DateTimeOffset StatusChangedAt { get; set; }

    /// <summary>How many times the sweeper sent the first message again (at most 3).</summary>
    public byte ResendCount { get; set; }

    /// <summary>JSON: page and rectangle, never text.</summary>
    public string? BlockedRegions { get; set; }

    /// <summary>JSON: <c>documentDates</c> of the text blob.</summary>
    public string? DocumentDates { get; set; }

    public DateTimeOffset CreatedAt { get; set; }

    /// <summary>Optimistic concurrency on review.</summary>
    public byte[] RowVersion { get; set; } = [];
}

/// <summary>How a version was extracted. The key is the version's id: a version has at most one extraction.</summary>
public sealed class Extraction
{
    public Guid VersionId { get; set; }
    public Guid UserId { get; set; }
    public required string Model { get; set; }
    public required string PromptVersion { get; set; }
    public string? DictionaryVersion { get; set; }
    public required string ExtractorVersion { get; set; }
    public DateTimeOffset ExtractedAt { get; set; }

    /// <summary>JSON: the places of results that could not be read (ADR-0018).</summary>
    public required string Unread { get; set; }
}

/// <summary>One result of one version, as extracted. Text is as printed.</summary>
public sealed class LabResult
{
    public Guid Id { get; set; }
    public Guid VersionId { get; set; }
    public Guid UserId { get; set; }
    public int Ordinal { get; set; }
    public required string PrintedName { get; set; }
    public string? ParameterCode { get; set; }
    public required string Value { get; set; }
    public string? Unit { get; set; }
    public string? RangeText { get; set; }
    public string? RangeLow { get; set; }
    public string? RangeHigh { get; set; }

    /// <summary><c>interval</c>, <c>lt</c>, <c>gt</c>, <c>text</c> or <c>none</c>.</summary>
    public required string RangeKind { get; set; }

    /// <summary><c>H</c> or <c>L</c>, mapped by code from <see cref="LabFlagPrinted"/>.</summary>
    public string? LabFlag { get; set; }

    public string? LabFlagPrinted { get; set; }
    public string? Icd9 { get; set; }
    public string? Material { get; set; }
    public string? Condition { get; set; }
    public string? Method { get; set; }
    public string? Analyser { get; set; }
    public string? SuggestedParameter { get; set; }
    public DateTimeOffset? CollectedAt { get; set; }

    /// <summary>False: a date without a printed time, stored at midnight.</summary>
    public bool CollectedHasTime { get; set; }

    public bool LowConfidence { get; set; }

    /// <summary>JSON: the result's own labelled dates.</summary>
    public required string Dates { get; set; }

    public required byte[] PageSha256 { get; set; }

    /// <summary>JSON: the word ids and boxes of the name, value, unit and range.</summary>
    public required string Source { get; set; }
}

/// <summary>A person. <c>Id</c> is our own UUIDv7; the Entra <c>oid</c> lives only in <see cref="ExternalId"/> (ADR-0015).</summary>
public sealed class User
{
    public Guid Id { get; set; }
    public required string ExternalId { get; set; }
    public required string Issuer { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
}

/// <summary>The consent of a user to one version of the consent text. One row per user and text version.</summary>
public sealed class Consent
{
    public Guid UserId { get; set; }
    public required string TextVersion { get; set; }
    public DateTimeOffset GivenAt { get; set; }
}

/// <summary>The imports of a user on one UTC day, for the daily limit (ADR-0013).</summary>
public sealed class DailyUsage
{
    public Guid UserId { get; set; }
    public DateOnly Day { get; set; }
    public int Imports { get; set; }
}
