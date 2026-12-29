<#import "template.ftl" as layout>
<@layout.emailLayout title=msg("identityProviderLinkTitle") link=link action=msg("identityProviderLinkAction") note=msg("identityProviderLinkNote", linkExpirationFormatter(linkExpiration))>
<p>${msg("identityProviderLinkIntro", identityProviderDisplayName, identityProviderContext.username)}</p>
</@layout.emailLayout>
