package app.mokun.kit.agents

public object AgentSkips {
    /** A skip record that stands for several identical skips; one skip says nothing extra. */
    public fun repeated(count: Int?): Int? = count?.takeIf { it > 1 }
}
