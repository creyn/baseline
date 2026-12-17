using System.Text.Json;
using Baseline.Api.Data;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Baseline.Api.Tests;

/// <summary>
/// Task 4.1: the EF model against its migrations, and against the contract it stores
/// (docs/data-model.md). No database is opened.
/// </summary>
public sealed class ModelTests
{
    private static BaselineDbContext NewContext() =>
        new(new DbContextOptionsBuilder<BaselineDbContext>().UseSqlServer().Options);

    [Fact]
    public void The_migrations_cover_every_change_of_the_model()
    {
        using var db = NewContext();

        // A failure here means the model changed without a new migration (tools/dotnet-local.sh ef ... migrations add).
        Assert.False(db.Database.HasPendingModelChanges());
    }

    /// <summary>The text columns of the model and the property of text.v1 each one stores.</summary>
    public static TheoryData<Type, string, string> TextColumns => new()
    {
        { typeof(Extraction), nameof(Extraction.Model), "properties/extraction/properties/model" },
        { typeof(Extraction), nameof(Extraction.PromptVersion), "properties/extraction/properties/promptVersion" },
        { typeof(Extraction), nameof(Extraction.DictionaryVersion), "properties/extraction/properties/dictionaryVersion" },
        { typeof(Extraction), nameof(Extraction.ExtractorVersion), "properties/extraction/properties/extractorVersion" },
        { typeof(LabResult), nameof(LabResult.PrintedName), "$defs/result/properties/name" },
        { typeof(LabResult), nameof(LabResult.Value), "$defs/result/properties/value" },
        { typeof(LabResult), nameof(LabResult.Unit), "$defs/result/properties/unit" },
        { typeof(LabResult), nameof(LabResult.RangeText), "$defs/result/properties/range/properties/text" },
        { typeof(LabResult), nameof(LabResult.RangeLow), "$defs/result/properties/range/properties/low" },
        { typeof(LabResult), nameof(LabResult.RangeHigh), "$defs/result/properties/range/properties/high" },
        { typeof(LabResult), nameof(LabResult.LabFlagPrinted), "$defs/result/properties/flagPrinted" },
        { typeof(LabResult), nameof(LabResult.Icd9), "$defs/result/properties/icd9" },
        { typeof(LabResult), nameof(LabResult.Material), "$defs/result/properties/material" },
        { typeof(LabResult), nameof(LabResult.Condition), "$defs/result/properties/condition" },
        { typeof(LabResult), nameof(LabResult.Method), "$defs/result/properties/method" },
        { typeof(LabResult), nameof(LabResult.Analyser), "$defs/result/properties/analyser" },
        { typeof(LabResult), nameof(LabResult.SuggestedParameter), "$defs/result/properties/suggestedParameter" },
    };

    [Theory]
    [MemberData(nameof(TextColumns))]
    public void A_text_column_is_as_long_as_the_contract_allows(Type entity, string property, string schemaPath)
    {
        using var db = NewContext();

        var column = db.Model.FindEntityType(entity)!.FindProperty(property)!;

        // The expected length is read from the contract's file, never copied here.
        Assert.Equal(MaxLength(schemaPath), column.GetMaxLength());
    }

    [Theory]
    [MemberData(nameof(TextColumns))]
    public void A_result_text_column_keeps_Polish_letters(Type entity, string property, string _)
    {
        if (entity != typeof(LabResult))
        {
            return; // The extraction's model and version names are ASCII identifiers (docs/data-model.md).
        }
        using var db = NewContext();

        var column = db.Model.FindEntityType(entity)!.FindProperty(property)!;

        // varchar would turn a Polish letter into '?': text as printed or made by the model is nvarchar.
        Assert.NotEqual(false, column.IsUnicode());
    }

    private static int MaxLength(string schemaPath)
    {
        using var schema = JsonDocument.Parse(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "contracts", "text.v1.schema.json")));
        var node = schemaPath.Split('/').Aggregate(schema.RootElement, (element, name) => element.GetProperty(name));
        return node.GetProperty("maxLength").GetInt32();
    }
}
