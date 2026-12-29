<#import "template.ftl" as layout>
<#assign requiredActionsText><#if requiredActions??><#list requiredActions><#items as reqActionItem>${msg("requiredAction.${reqActionItem}")}<#sep>, </#sep></#items></#list></#if></#assign>
<@layout.emailLayout title=msg("executeActionsTitle") link=link action=msg("executeActionsAction") note=msg("executeActionsNote", linkExpirationFormatter(linkExpiration))>
<p>${msg("executeActionsIntro", requiredActionsText)}</p>
</@layout.emailLayout>
